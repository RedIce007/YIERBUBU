use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, time::Duration};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Tool {
    Codex,
    Claude,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    pub codex: bool,
    pub claude: bool,
    pub reactions: bool,
    pub actions_only: bool,
    pub team: bool,
    pub actions: ActionBindings,
}

// These choices belong to local settings only. A hook can report a state,
// never an action ID. Unknown choices degrade to a silent state.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ReactionChoice {
    AiThink,
    AiType,
    AiRaise,
    AiCelebrate,
    AiFrustrated,
    Tea,
    Boba,
    Cola,
    Noodle,
    Drumstick,
    Cookie,
    CheekRub,
    Stretch,
    Whistle,
    #[serde(other)]
    None,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default)]
pub struct ActionBindings {
    pub start: ReactionChoice,
    pub typing: ReactionChoice,
    pub command: ReactionChoice,
    pub testing: ReactionChoice,
    pub passed: ReactionChoice,
    pub attention: ReactionChoice,
    pub end: ReactionChoice,
    pub failed: ReactionChoice,
}

impl Default for ActionBindings {
    fn default() -> Self {
        Self {
            start: ReactionChoice::AiThink,
            typing: ReactionChoice::AiType,
            command: ReactionChoice::AiType,
            testing: ReactionChoice::AiType,
            passed: ReactionChoice::AiCelebrate,
            attention: ReactionChoice::AiRaise,
            end: ReactionChoice::None,
            failed: ReactionChoice::AiFrustrated,
        }
    }
}

impl Preferences {
    pub fn enabled(&self, tool: Tool) -> bool {
        match tool {
            Tool::Codex => self.codex,
            Tool::Claude => self.claude,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Start,
    Join,
    Leave,
    Attention,
    Resume,
    Editing,
    Typing,
    Command,
    Testing,
    Passed,
    CheckFailed,
    RunFailed,
    End,
    Failed,
    Cancel,
}

// Only opaque per-launch identifiers cross the loopback socket. In particular,
// the WebView never receives these identifiers, tool arguments or raw events.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub token: String,
    pub tool: Tool,
    pub session: String,
    pub turn: Option<String>,
    pub request: Option<String>,
    pub kind: Kind,
    pub at: u64,
}

#[derive(Clone, Copy, Serialize, Debug, PartialEq, Eq)]
pub struct Notice {
    pub tool: Tool,
    pub kind: Kind,
}

#[derive(Default, Serialize)]
pub struct Counts {
    pub active: usize,
    pub pending: usize,
    /// Revision when the newest still-pending approval arrived. No request ID leaves Rust.
    #[serde(rename = "pendingRevision")]
    pub pending_revision: u64,
    pub workers: usize,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub revision: u64,
    pub preferences: Preferences,
    pub codex: Counts,
    pub claude: Counts,
    pub notice: Option<Notice>,
}

struct Session {
    tool: Tool,
    id: String,
    turn: Option<String>,
    previous_turns: VecDeque<String>,
    last: u64,
    started: Option<u64>,
    active: bool,
    pending: Vec<(String, u64)>,
    workers: Vec<String>,
    resolved: VecDeque<String>,
    last_alert: Option<u64>,
    announced: VecDeque<String>,
    last_activity: [Option<u64>; 3],
}

impl Session {
    fn announce_activity(&mut self, kind: Kind, at: u64) -> bool {
        let index = match kind {
            Kind::Typing => 0,
            Kind::Command => 1,
            Kind::Testing => 2,
            _ => return false,
        };
        if self.last_activity[index].is_some_and(|last| at.saturating_sub(last) < 10_000) {
            return false;
        }
        self.last_activity[index] = Some(at);
        true
    }
}

// Expire silently if a tool dies. Keep a short-lived record of stopped sessions
// so a duplicate Stop or late PostToolUse cannot resurrect a finished turn.
const TTL: u64 = 30 * 60 * 1000;
const MAX_SESSIONS: usize = 64;
const MAX_REQUESTS: usize = 32;
const MAX_PREVIOUS_TURNS: usize = 32;

#[derive(Default)]
pub struct Sessions {
    entries: Vec<Session>,
    reports: VecDeque<(Tool, String)>,
    revision: u64,
}

impl Sessions {
    pub fn snapshot(&self, preferences: Preferences, notice: Option<Notice>) -> Snapshot {
        let mut result = Snapshot {
            revision: self.revision,
            preferences,
            codex: Counts::default(),
            claude: Counts::default(),
            notice,
        };
        for session in self.entries.iter().filter(|s| s.active) {
            let counts = match session.tool {
                Tool::Codex => &mut result.codex,
                Tool::Claude => &mut result.claude,
            };
            counts.active += 1;
            counts.pending += session.pending.len();
            if let Some((_, revision)) = session.pending.last() {
                counts.pending_revision = counts.pending_revision.max(*revision);
            }
            counts.workers += session.workers.len();
        }
        result
    }

    pub fn settings_changed(&mut self, prefs: Preferences) -> Snapshot {
        if !prefs.team {
            for session in &mut self.entries {
                session.workers.clear();
            }
        }
        self.revision += 1;
        self.snapshot(prefs, None)
    }

    pub fn clear(&mut self, tool: Option<Tool>) {
        self.entries.retain(|s| tool.is_some_and(|t| s.tool != t));
        self.revision += 1;
    }

    pub fn next_timeout(&self, now: u64) -> Option<Duration> {
        self.entries
            .iter()
            .map(|s| s.last)
            .min()
            .map(|last| Duration::from_millis((last + TTL).saturating_sub(now).max(1)))
    }

    pub fn expire(&mut self, now: u64) -> bool {
        let mut changed = false;
        self.entries.retain(|s| {
            let stale = now.saturating_sub(s.last) >= TTL;
            changed |= stale && s.active;
            !stale
        });
        if changed {
            self.revision += 1;
        }
        changed
    }

    pub fn apply(&mut self, e: Event, prefs: Preferences, now: u64) -> Option<Notice> {
        let valid = |s: &str| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit());
        if !prefs.enabled(e.tool)
            || now.abs_diff(e.at) > 30_000
            || !valid(&e.session)
            || e.request.as_deref().is_some_and(|id| !valid(id))
            || e.turn.as_deref().is_some_and(|id| !valid(id))
        {
            return None;
        }
        // Out-of-band results never resolve approvals, end active sessions
        // or create new ones. The CLI may already have sent SessionEnd.
        if matches!(e.kind, Kind::Passed | Kind::CheckFailed | Kind::RunFailed) {
            let key = (e.tool, e.session);
            if e.turn.is_some() || e.request.is_some() || self.reports.contains(&key) {
                return None;
            }
            if self.reports.len() == MAX_SESSIONS {
                self.reports.pop_front();
            }
            self.reports.push_back(key);
            self.revision += 1;
            return Some(Notice {
                tool: e.tool,
                kind: e.kind,
            });
        }
        // A local Codex desktop turn can start at PreToolUse. Require both
        // correlations so a stray post, anonymous activity or retry cannot start it.
        let tool_start = e.tool == Tool::Codex
            && e.turn.is_some()
            && e.request.is_some()
            && matches!(e.kind, Kind::Editing | Kind::Command | Kind::Testing);
        let i = match self
            .entries
            .iter()
            .position(|s| s.tool == e.tool && s.id == e.session)
        {
            Some(i) => i,
            None => {
                if !tool_start
                    && !matches!(
                        e.kind,
                        Kind::Start | Kind::Attention | Kind::End | Kind::Failed
                    )
                {
                    return None;
                }
                if self.entries.len() >= MAX_SESSIONS {
                    let index = self.entries.iter().position(|s| !s.active)?;
                    self.entries.swap_remove(index);
                }
                self.entries.push(Session {
                    tool: e.tool,
                    id: e.session,
                    turn: None,
                    previous_turns: VecDeque::new(),
                    last: e.at,
                    started: None,
                    active: true,
                    pending: vec![],
                    workers: vec![],
                    resolved: VecDeque::new(),
                    last_alert: None,
                    announced: VecDeque::new(),
                    last_activity: [None; 3],
                });
                self.entries.len() - 1
            }
        };
        let s = &mut self.entries[i];
        // Parallel commands can deliver in reverse order. A newer request must
        // not suppress a distinct pending request from the same turn.
        if e.at < s.started.unwrap_or(0)
            || e.turn
                .as_ref()
                .is_some_and(|turn| s.previous_turns.contains(turn))
        {
            return None;
        }
        if s.active && s.turn.is_none() && e.kind != Kind::Start {
            s.turn = e.turn.clone();
        }
        let new_turn = e.turn.is_some() && e.turn != s.turn;
        if e.kind == Kind::Start || (tool_start && !s.active && new_turn) {
            let duplicate = match e.turn {
                Some(_) => !new_turn,
                None => s.active && s.started.is_some_and(|last| e.at - last < 1000),
            };
            if e.at < s.last || duplicate {
                return None;
            }
            if let Some(previous) = s.turn.take() {
                if s.previous_turns.len() == MAX_PREVIOUS_TURNS {
                    s.previous_turns.pop_front();
                }
                s.previous_turns.push_back(previous);
            }
            // Only a submission gives a lower time bound. Parallel tool calls
            // and their approval requests can predate the first one we saw.
            s.started = (e.kind == Kind::Start).then_some(e.at);
            s.turn = e.turn;
            s.pending.clear();
            s.resolved.clear();
            s.workers.clear();
            s.announced.clear();
            s.last_activity = [None; 3];
            s.last_alert = None;
            s.active = true;
        } else if new_turn || !s.active {
            return None;
        }
        s.last = s.last.max(e.at);
        let mut notice_kind = e.kind;
        match e.kind {
            Kind::Join | Kind::Leave => {
                if !prefs.team {
                    return None;
                }
                let id = e.request?;
                if e.kind == Kind::Join {
                    if s.workers.contains(&id) || s.workers.len() >= MAX_REQUESTS {
                        return None;
                    }
                    s.workers.push(id);
                } else {
                    let index = s.workers.iter().position(|agent| *agent == id)?;
                    s.workers.swap_remove(index);
                }
            }
            Kind::Attention => {
                if let Some(id) = e.request {
                    if s.pending.iter().any(|(key, _)| key == &id) || s.resolved.contains(&id) {
                        return None;
                    }
                    if s.pending.len() < MAX_REQUESTS {
                        s.pending.push((id, self.revision + 1));
                    }
                } else if s
                    .last_alert
                    .is_some_and(|last| e.at.saturating_sub(last) < 5000)
                {
                    return None;
                }
                s.last_alert = Some(e.at);
            }
            Kind::Editing | Kind::Command | Kind::Testing => {
                if let Some(id) = e.request {
                    if s.resolved.contains(&id) || s.announced.contains(&id) {
                        return None;
                    }
                    if s.announced.len() == MAX_REQUESTS {
                        s.announced.pop_front();
                    }
                    s.announced.push_back(id);
                }
                if e.kind == Kind::Editing {
                    notice_kind = Kind::Typing;
                }
                if !s.announce_activity(notice_kind, e.at) {
                    return None;
                }
            }
            Kind::Resume | Kind::Typing => {
                let mut cleared = false;
                let mut announced = false;
                if let Some(id) = e.request {
                    announced = s.announced.contains(&id);
                    if s.resolved.contains(&id) {
                        return None;
                    }
                    if let Some(index) = s.pending.iter().position(|(key, _)| key == &id) {
                        // Keep arrival order so the last entry is always the newest pending one.
                        s.pending.remove(index);
                        cleared = true;
                    }
                    if s.resolved.len() == MAX_REQUESTS {
                        s.resolved.pop_front();
                    }
                    s.resolved.push_back(id);
                }
                // A burst of edits can resolve multiple permissions. Update the
                // badge immediately without replaying the same menu action.
                if e.kind != Kind::Typing || announced || !s.announce_activity(Kind::Typing, e.at) {
                    if !cleared {
                        return None;
                    }
                    notice_kind = Kind::Resume;
                }
            }
            Kind::End | Kind::Failed | Kind::Cancel => {
                s.active = false;
                s.pending.clear();
            }
            Kind::Start => {}
            Kind::Passed | Kind::CheckFailed | Kind::RunFailed => {
                unreachable!("handled before session lookup")
            }
        }
        self.revision += 1;
        Some(Notice {
            tool: e.tool,
            kind: notice_kind,
        })
    }
}
