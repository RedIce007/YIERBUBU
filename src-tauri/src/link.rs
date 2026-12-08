use std::{
    net::{Ipv6Addr, SocketAddr, SocketAddrV6, ToSocketAddrs, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use socket2::{Domain, Protocol, Socket, Type};
use tauri::{AppHandle, Emitter, Manager, State};

const MAGIC: &[u8; 2] = b"YB";
const VERSION: u8 = 1;
const MSG_HELLO: u8 = 1;
const MSG_WELCOME: u8 = 2;
const MSG_STATE: u8 = 3;
const MSG_KEEP: u8 = 4;
const MSG_BYE: u8 = 5;
const MSG_HOST_CHARACTER: u8 = 6;
const MSG_RUB: u8 = 7;
const TOKEN_LEN: usize = 8;
const HEADER_LEN: usize = 2 + 1 + 1 + TOKEN_LEN;
const KEEP_INTERVAL: Duration = Duration::from_secs(20);
const PEER_TIMEOUT: Duration = Duration::from_secs(60);
const SESSION_TTL: Duration = Duration::from_secs(48 * 60 * 60);
const POLL_SLEEP: Duration = Duration::from_millis(50);
/// Shared backup door; not written into the desk code.
const FIXED_PORT: u16 = 42110;
const FIXED_KNOCK_AFTER: Duration = Duration::from_secs(2);
const WAIT_HINT_AFTER: Duration = Duration::from_secs(20);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CoarseState {
    Idle,
    Typing,
    Playing,
    Slacking,
    Sleeping,
}

impl CoarseState {
    fn from_byte(value: u8) -> Option<Self> {
        match value {
            0 => Some(Self::Idle),
            1 => Some(Self::Typing),
            2 => Some(Self::Playing),
            3 => Some(Self::Slacking),
            4 => Some(Self::Sleeping),
            _ => None,
        }
    }

    fn as_byte(self) -> u8 {
        match self {
            Self::Idle => 0,
            Self::Typing => 1,
            Self::Playing => 2,
            Self::Slacking => 3,
            Self::Sleeping => 4,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PairRole {
    Host,
    Guest,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PairPhase {
    Idle,
    Waiting,
    Connected,
    AddressChanged,
    Failed,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStatus {
    pub phase: PairRolePhase,
    pub role: Option<PairRole>,
    pub code: Option<String>,
    pub detail: String,
    pub peer_state: Option<CoarseState>,
    pub host_character: Option<&'static str>,
    pub remaining_secs: Option<u64>,
    pub can_host: bool,
    pub peer_age_secs: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PairRolePhase {
    Idle,
    Waiting,
    Connected,
    AddressChanged,
    Failed,
}

impl From<PairPhase> for PairRolePhase {
    fn from(value: PairPhase) -> Self {
        match value {
            PairPhase::Idle => Self::Idle,
            PairPhase::Waiting => Self::Waiting,
            PairPhase::Connected => Self::Connected,
            PairPhase::AddressChanged => Self::AddressChanged,
            PairPhase::Failed => Self::Failed,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedPair {
    /// "host" or "guest". Empty / missing means host for older saves.
    pub role: String,
    pub token_hex: String,
    pub port: u16,
    pub started_unix: u64,
    pub host_character: String,
    pub code: String,
}

struct LiveSession {
    role: PairRole,
    token: [u8; TOKEN_LEN],
    sockets: Vec<UdpSocket>,
    bound_ip: Arc<Mutex<Ipv6Addr>>,
    port: u16,
    code: Arc<Mutex<String>>,
    started: Instant,
    started_unix: u64,
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    peer: Arc<Mutex<Option<SocketAddr>>>,
    reply: Arc<Mutex<Option<UdpSocket>>>,
    phase: Arc<Mutex<PairPhase>>,
    detail: Arc<Mutex<String>>,
    local_state: Arc<Mutex<CoarseState>>,
    peer_state: Arc<Mutex<CoarseState>>,
    host_character: Arc<Mutex<&'static str>>,
    peer_seen: Arc<Mutex<Option<Instant>>>,
}

pub struct PairLink {
    session: Mutex<Option<LiveSession>>,
}

impl Default for PairLink {
    fn default() -> Self {
        Self {
            session: Mutex::new(None),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PairEvent {
    phase: PairRolePhase,
    role: Option<PairRole>,
    code: Option<String>,
    detail: String,
    peer_state: Option<CoarseState>,
    host_character: Option<&'static str>,
    remaining_secs: Option<u64>,
    can_host: bool,
    peer_age_secs: Option<u64>,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn can_host_now() -> bool {
    stable_global_ipv6().is_ok()
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ipv6Check {
    pub has_global: bool,
    pub global: Option<String>,
    pub outbound_ok: bool,
    pub detail: String,
}

fn probe_outbound_ipv6() -> Result<String, String> {
    let addrs = ("ipv6.google.com", 443u16)
        .to_socket_addrs()
        .map_err(|error| format!("解析探测地址失败：{error}"))?;
    let mut saw_v6 = false;
    let mut last = String::from("没有连上仅 IPv6 的探测地址");
    for addr in addrs {
        let SocketAddr::V6(v6) = addr else {
            continue;
        };
        saw_v6 = true;
        let socket = Socket::new(Domain::IPV6, Type::STREAM, Some(Protocol::TCP))
            .map_err(|error| error.to_string())?;
        socket
            .set_only_v6(true)
            .map_err(|error| error.to_string())?;
        match socket.connect_timeout(&SocketAddr::V6(v6).into(), Duration::from_secs(3)) {
            Ok(()) => return Ok(format!("外网 IPv6 出站可用（连上了 {}）。", v6.ip())),
            Err(error) => last = error.to_string(),
        }
    }
    if !saw_v6 {
        return Err("解析结果里没有 IPv6 地址".into());
    }
    Err(last)
}

fn describe_ipv6_check(has_global: bool, global: Option<&str>, outbound: Result<&str, &str>) -> String {
    let mut parts = Vec::new();
    match (has_global, global) {
        (true, Some(ip)) => parts.push(format!("本机有稳定全球 IPv6：{ip}。可以挂工位号。")),
        _ => parts.push("本机没有稳定全球 IPv6，不能挂工位号，只能去找对方。".into()),
    }
    match outbound {
        Ok(note) => parts.push(note.to_string()),
        Err(error) => parts.push(format!("外网 IPv6 出站没通：{error}。")),
    }
    parts.push(
        "这只说明出站，看不出对方能不能敲进来。浏览器详细自查可打开 https://test-ipv6.com/ 或 https://test-ipv6.run/ 。"
            .into(),
    );
    parts.join(" ")
}

#[tauri::command]
pub fn check_ipv6_connectivity() -> Ipv6Check {
    let global = stable_global_ipv6().ok();
    let outbound = probe_outbound_ipv6();
    let global_text = global.as_ref().map(ToString::to_string);
    let detail = describe_ipv6_check(
        global.is_some(),
        global_text.as_deref(),
        outbound.as_ref().map(String::as_str).map_err(String::as_str),
    );
    Ipv6Check {
        has_global: global.is_some(),
        global: global.map(|ip| ip.to_string()),
        outbound_ok: outbound.is_ok(),
        detail,
    }
}

fn advertised_port_usable(port: u16) -> bool {
    port != 0 && port != FIXED_PORT
}

fn choose_advertised_port(saved: Option<u16>, drawn: u16) -> Result<u16, &'static str> {
    match saved {
        Some(saved) if drawn == saved => Ok(saved),
        Some(_) => Err("没有守住原来的工位号端口。"),
        None if advertised_port_usable(drawn) => Ok(drawn),
        None => Err("暂时挂不出工位号，请稍后再试。"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum KnockDoor {
    Advertised,
    Fixed,
}

fn knock_doors(elapsed: Duration) -> &'static [KnockDoor] {
    if elapsed < FIXED_KNOCK_AFTER {
        &[KnockDoor::Advertised]
    } else {
        &[KnockDoor::Advertised, KnockDoor::Fixed]
    }
}

#[derive(Debug)]
enum WaitNotice {
    None,
    Hint(&'static str),
    Failed(&'static str),
}

fn waiting_notice(role: PairRole, elapsed: Duration) -> WaitNotice {
    if elapsed < WAIT_HINT_AFTER {
        return WaitNotice::None;
    }
    if role == PairRole::Guest && elapsed >= WAIT_HINT_AFTER + Duration::from_secs(10) {
        return WaitNotice::Failed("还是敲不开对方的门。把你的工位号发给对方，让对方来找你。");
    }
    WaitNotice::Hint(if role == PairRole::Guest {
        "敲不开对方的门。把你的工位号发给对方，让对方来找你。"
    } else {
        "还没人过来。请把完整工位号发给对方，不要发屏幕上缩短的那一行。"
    })
}

fn saved_is_guest(role: &str) -> bool {
    role == "guest"
}

fn npc_character(code: &str) -> Option<&'static str> {
    match code.trim().to_ascii_lowercase().as_str() {
        "yier" => Some("一二"),
        "bubu" => Some("布布"),
        _ => None,
    }
}

fn random_coarse() -> CoarseState {
    const STATES: [CoarseState; 5] = [
        CoarseState::Idle,
        CoarseState::Typing,
        CoarseState::Playing,
        CoarseState::Slacking,
        CoarseState::Sleeping,
    ];
    let index = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as usize % STATES.len())
        .unwrap_or(0);
    STATES[index]
}

fn next_coarse(state: CoarseState) -> CoarseState {
    match state {
        CoarseState::Idle => CoarseState::Typing,
        CoarseState::Typing => CoarseState::Playing,
        CoarseState::Playing => CoarseState::Slacking,
        CoarseState::Slacking => CoarseState::Sleeping,
        CoarseState::Sleeping => CoarseState::Idle,
    }
}

fn random_token() -> [u8; TOKEN_LEN] {
    let mut token = [0u8; TOKEN_LEN];
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    token.copy_from_slice(&nanos.to_le_bytes()[..8]);
    let mix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos().rotate_left(17))
        .unwrap_or(1);
    for (i, byte) in token.iter_mut().enumerate() {
        *byte ^= mix.to_le_bytes()[i];
        *byte ^= (i as u8).wrapping_mul(37);
    }
    token
}

fn token_hex(token: &[u8; TOKEN_LEN]) -> String {
    token.iter().map(|b| format!("{b:02x}")).collect()
}

fn parse_token_hex(value: &str) -> Option<[u8; TOKEN_LEN]> {
    if value.len() != TOKEN_LEN * 2 {
        return None;
    }
    let mut token = [0u8; TOKEN_LEN];
    for i in 0..TOKEN_LEN {
        token[i] = u8::from_str_radix(&value[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(token)
}

fn encode_code(ip: Ipv6Addr, port: u16, token: &[u8; TOKEN_LEN]) -> String {
    format!("yb1-[{ip}]:{port}/{}", token_hex(token))
}

fn parse_code(code: &str) -> Result<(Ipv6Addr, u16, [u8; TOKEN_LEN]), String> {
    let trimmed = code.trim();
    let rest = trimmed
        .strip_prefix("yb1-")
        .ok_or("工位号格式不对，应以 yb1- 开头")?;
    let (addr_part, token_part) = rest.rsplit_once('/').ok_or("工位号不完整")?;
    let (host, port_text) = addr_part.rsplit_once(':').ok_or("工位号不完整")?;
    let ip_text = host
        .strip_prefix('[')
        .and_then(|value| value.strip_suffix(']'))
        .ok_or("工位号地址需写成 [IPv6] 形式")?;
    let ip: Ipv6Addr = ip_text
        .parse()
        .map_err(|_| "无法解析 IPv6 地址".to_string())?;
    if ip.is_loopback() || ip.is_unicast_link_local() || ip.is_multicast() || ip.is_unspecified() {
        return Err("工位号里的地址不是可用的全球 IPv6".into());
    }
    let port: u16 = port_text.parse().map_err(|_| "工位号无效".to_string())?;
    if port == 0 {
        return Err("工位号无效".into());
    }
    let token = parse_token_hex(token_part).ok_or("工位号口令格式不对")?;
    Ok((ip, port, token))
}

fn character_byte(name: &str) -> u8 {
    if name == "布布" {
        1
    } else {
        0
    }
}

fn character_name(byte: u8) -> &'static str {
    if byte == 1 {
        "布布"
    } else {
        "一二"
    }
}

fn other_character(name: &str) -> &'static str {
    if name == "布布" {
        "一二"
    } else {
        "布布"
    }
}

fn packet(msg: u8, token: &[u8; TOKEN_LEN], payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(HEADER_LEN + payload.len());
    out.extend_from_slice(MAGIC);
    out.push(VERSION);
    out.push(msg);
    out.extend_from_slice(token);
    out.extend_from_slice(payload);
    out
}

fn parse_packet(buf: &[u8]) -> Option<(u8, [u8; TOKEN_LEN], &[u8])> {
    if buf.len() < HEADER_LEN || &buf[0..2] != MAGIC || buf[2] != VERSION {
        return None;
    }
    let mut token = [0u8; TOKEN_LEN];
    token.copy_from_slice(&buf[4..HEADER_LEN]);
    Some((buf[3], token, &buf[HEADER_LEN..]))
}

fn bind_udp_v6(port: u16) -> Result<UdpSocket, String> {
    let socket = Socket::new(Domain::IPV6, Type::DGRAM, Some(Protocol::UDP))
        .map_err(|error| format!("无法打开 IPv6 套接字：{error}"))?;
    socket
        .set_only_v6(true)
        .map_err(|error| format!("无法设置只听 IPv6：{error}"))?;
    let addr = SocketAddr::V6(SocketAddrV6::new(Ipv6Addr::UNSPECIFIED, port, 0, 0));
    socket
        .bind(&addr.into())
        .map_err(|error| format!("无法在端口 {port} 监听：{error}"))?;
    socket
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    Ok(socket.into())
}

fn bind_host_doors(prefer_port: Option<u16>) -> Result<(Vec<UdpSocket>, u16), String> {
    let fixed = bind_udp_v6(FIXED_PORT).ok();
    let random = if let Some(port) = prefer_port {
        let socket = bind_udp_v6(port).map_err(|_| {
            "原来的工位号端口还占着，请稍后再试。工位号没有换。".to_string()
        })?;
        let got = socket
            .local_addr()
            .map_err(|error| error.to_string())?
            .port();
        if got != port {
            return Err("没有守住原来的工位号端口。".into());
        }
        socket
    } else {
        let mut socket = bind_udp_v6(0)?;
        if !advertised_port_usable(
            socket
                .local_addr()
                .map_err(|error| error.to_string())?
                .port(),
        ) {
            drop(socket);
            socket = bind_udp_v6(0)?;
        }
        socket
    };
    let drawn = random
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let port = choose_advertised_port(prefer_port, drawn)?;
    let mut sockets = vec![random];
    if let Some(fixed) = fixed {
        sockets.push(fixed);
    }
    Ok((sockets, port))
}

fn bind_guest() -> Result<UdpSocket, String> {
    bind_udp_v6(0)
}

fn clone_sockets(sockets: &[UdpSocket]) -> Result<Vec<UdpSocket>, String> {
    sockets
        .iter()
        .map(|socket| socket.try_clone().map_err(|error| error.to_string()))
        .collect()
}

fn send_on(socket: &UdpSocket, token: &[u8; TOKEN_LEN], msg: u8, payload: &[u8], peer: SocketAddr) {
    let _ = socket.send_to(&packet(msg, token, payload), peer);
}

fn send_via_session(session: &LiveSession, msg: u8, payload: &[u8], peer: SocketAddr) {
    if let Some(reply) = session.reply.lock().unwrap().as_ref() {
        send_on(reply, &session.token, msg, payload, peer);
        return;
    }
    for socket in &session.sockets {
        send_on(socket, &session.token, msg, payload, peer);
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn stable_global_ipv6() -> Result<Ipv6Addr, String> {
    collect_global_ipv6().ok_or_else(|| {
        "找不到稳定的全球 IPv6 地址。请确认本机已获得全球 IPv6，且不是仅链路本地地址。"
            .into()
    })
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn collect_global_ipv6() -> Option<Ipv6Addr> {
    use std::ffi::CStr;
    use std::ptr;

    unsafe {
        let mut list: *mut libc::ifaddrs = ptr::null_mut();
        if libc::getifaddrs(&mut list) != 0 {
            return None;
        }
        let mut preferred = Vec::new();
        let mut fallback = Vec::new();
        let mut cursor = list;
        while !cursor.is_null() {
            let entry = &*cursor;
            cursor = entry.ifa_next;
            if entry.ifa_addr.is_null() {
                continue;
            }
            if (*entry.ifa_addr).sa_family as i32 != libc::AF_INET6 {
                continue;
            }
            let sockaddr = &*(entry.ifa_addr as *const libc::sockaddr_in6);
            let ip = Ipv6Addr::from(sockaddr.sin6_addr.s6_addr);
            if ip.is_loopback()
                || ip.is_unicast_link_local()
                || ip.is_multicast()
                || ip.is_unspecified()
                || (ip.segments()[0] & 0xfe00) == 0xfc00
            {
                continue;
            }
            let name = if entry.ifa_name.is_null() {
                String::new()
            } else {
                CStr::from_ptr(entry.ifa_name)
                    .to_string_lossy()
                    .into_owned()
            };
            if name.starts_with("en") || name.starts_with("eth") || name.starts_with("wlan") {
                preferred.push(ip);
            } else if !name.starts_with("utun") && !name.starts_with("awdl") && !name.starts_with("llw")
            {
                fallback.push(ip);
            }
        }
        libc::freeifaddrs(list);
        // ifconfig on macOS lists the secured/stable address before the temporary one.
        preferred.into_iter().next().or_else(|| fallback.into_iter().next())
    }
}

#[cfg(windows)]
fn stable_global_ipv6() -> Result<Ipv6Addr, String> {
    use windows::Win32::{
        Foundation::ERROR_BUFFER_OVERFLOW,
        NetworkManagement::IpHelper::{
            GetAdaptersAddresses, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER,
            GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH,
        },
        Networking::WinSock::{
            AF_INET6, IpDadStatePreferred, IpSuffixOriginRandom, SOCKADDR_IN6,
        },
    };

    unsafe {
        let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
        let mut size = 0u32;
        let first = GetAdaptersAddresses(AF_INET6.0 as u32, flags, None, None, &mut size);
        if first != ERROR_BUFFER_OVERFLOW.0 {
            return Err("无法读取本机 IPv6 地址".into());
        }
        let mut buffer = vec![0u8; size as usize];
        let head = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        let status = GetAdaptersAddresses(AF_INET6.0 as u32, flags, None, Some(head), &mut size);
        if status != 0 {
            return Err("无法读取本机 IPv6 地址".into());
        }

        let mut preferred = Vec::new();
        let mut fallback = Vec::new();
        let mut adapter = head;
        while !adapter.is_null() {
            let adapter_ref = &*adapter;
            let mut unicast = adapter_ref.FirstUnicastAddress;
            while !unicast.is_null() {
                let addr = &*unicast;
                if !addr.Address.lpSockaddr.is_null() {
                    let sockaddr = &*(addr.Address.lpSockaddr as *const SOCKADDR_IN6);
                    if sockaddr.sin6_family == AF_INET6 {
                        let ip = Ipv6Addr::from(sockaddr.sin6_addr.u.Byte);
                        let usable = !(ip.is_loopback()
                            || ip.is_unicast_link_local()
                            || ip.is_multicast()
                            || ip.is_unspecified()
                            || (ip.segments()[0] & 0xfe00) == 0xfc00)
                            && addr.DadState == IpDadStatePreferred;
                        if usable {
                            // Prefer stable addresses over Windows temporary privacy addresses.
                            if addr.SuffixOrigin != IpSuffixOriginRandom {
                                preferred.push(ip);
                            } else {
                                fallback.push(ip);
                            }
                        }
                    }
                }
                unicast = addr.Next;
            }
            adapter = adapter_ref.Next;
        }

        preferred
            .into_iter()
            .next()
            .or_else(|| fallback.into_iter().next())
            .ok_or_else(|| {
                "找不到稳定的全球 IPv6 地址。请在 Windows「设置 → 网络和 Internet」确认已获得全球 IPv6，并允许应用通过防火墙。"
                    .into()
            })
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn stable_global_ipv6() -> Result<Ipv6Addr, String> {
    Err("当前平台暂不支持 IPv6 结伴".into())
}


fn emit_status(app: &AppHandle, event: PairEvent) {
    let _ = app.emit("pair-status", &event);
    if let Some(settings) = app.get_webview_window("settings") {
        let _ = settings.emit("pair-status", &event);
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("pair-status", &event);
    }
    if let Some(menu) = app.get_webview_window("pet-menu") {
        let _ = menu.emit("pair-status", &event);
    }
}

fn status_from_session(session: &LiveSession) -> PairEvent {
    let phase = *session.phase.lock().unwrap();
    let remaining = SESSION_TTL
        .checked_sub(session.started.elapsed())
        .map(|d| d.as_secs());
    PairEvent {
        phase: phase.into(),
        role: Some(session.role),
        code: Some(session.code.lock().unwrap().clone()),
        detail: session.detail.lock().unwrap().clone(),
        peer_state: if phase == PairPhase::Connected {
            Some(*session.peer_state.lock().unwrap())
        } else {
            None
        },
        host_character: Some(*session.host_character.lock().unwrap()),
        remaining_secs: remaining,
        can_host: can_host_now(),
        peer_age_secs: session
            .peer_seen
            .lock()
            .unwrap()
            .map(|seen| seen.elapsed().as_secs()),
    }
}

fn stop_session(session: &mut LiveSession) {
    session.stop.store(true, Ordering::Relaxed);
    if let Some(handle) = session.worker.take() {
        let _ = handle.join();
    }
}

fn spawn_worker(app: AppHandle, session_bits: WorkerBits) -> JoinHandle<()> {
    thread::Builder::new()
        .name("yierbubu-pair".into())
        .spawn(move || worker_loop(app, session_bits))
        .expect("failed to start pair worker")
}

struct WorkerBits {
    role: PairRole,
    token: [u8; TOKEN_LEN],
    sockets: Vec<UdpSocket>,
    bound_ip: Arc<Mutex<Ipv6Addr>>,
    advertised_port: u16,
    code: Arc<Mutex<String>>,
    started: Instant,
    stop: Arc<AtomicBool>,
    peer: Arc<Mutex<Option<SocketAddr>>>,
    reply: Arc<Mutex<Option<UdpSocket>>>,
    phase: Arc<Mutex<PairPhase>>,
    detail: Arc<Mutex<String>>,
    local_state: Arc<Mutex<CoarseState>>,
    peer_state: Arc<Mutex<CoarseState>>,
    host_character: Arc<Mutex<&'static str>>,
    peer_seen: Arc<Mutex<Option<Instant>>>,
    random_peer: Option<SocketAddr>,
    fixed_peer: Option<SocketAddr>,
    npc: bool,
}

fn npc_worker(app: AppHandle, bits: WorkerBits) {
    let mut last = *bits.peer_state.lock().unwrap();
    while !bits.stop.load(Ordering::Relaxed) {
        let pause = 4 + (SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos() % 6)
            .unwrap_or(2));
        for _ in 0..pause * 10 {
            if bits.stop.load(Ordering::Relaxed) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let mut next = random_coarse();
        if next == last {
            next = next_coarse(last);
        }
        last = next;
        *bits.peer_state.lock().unwrap() = next;
        *bits.peer_seen.lock().unwrap() = Some(Instant::now());
        let _ = app.emit("pair-peer-state", next);
        emit_pair_snapshot(&app, &bits);
    }
}

fn worker_loop(app: AppHandle, bits: WorkerBits) {
    if bits.npc {
        npc_worker(app, bits);
        return;
    }
    let mut last_send = Instant::now() - KEEP_INTERVAL;
    let mut last_peer = Instant::now();
    let mut last_emitted_peer = CoarseState::Idle;
    let mut wait_hinted = false;
    let mut buf = [0u8; 256];

    if bits.role == PairRole::Guest {
        if let Some(peer) = bits.random_peer {
            *bits.peer.lock().unwrap() = Some(peer);
            for socket in &bits.sockets {
                send_on(socket, &bits.token, MSG_HELLO, &[], peer);
            }
            last_send = Instant::now();
        }
    }

    while !bits.stop.load(Ordering::Relaxed) {
        if bits.started.elapsed() >= SESSION_TTL {
            *bits.phase.lock().unwrap() = PairPhase::Failed;
            *bits.detail.lock().unwrap() =
                "工位号已满约 48 小时。确认后可摘掉，再挂一块新的。".into();
            emit_pair_snapshot(&app, &bits);
            break;
        }

        if bits.role == PairRole::Host {
            if let Ok(current) = stable_global_ipv6() {
                let mut bound = bits.bound_ip.lock().unwrap();
                if current != *bound {
                    *bound = current;
                    let new_code = encode_code(current, bits.advertised_port, &bits.token);
                    *bits.code.lock().unwrap() = new_code;
                    *bits.phase.lock().unwrap() = PairPhase::AddressChanged;
                    *bits.detail.lock().unwrap() =
                        "地址变了，请再复制一次工位号。端口没有换。".into();
                    drop(bound);
                    emit_pair_snapshot(&app, &bits);
                }
            }
        }

        for socket in &bits.sockets {
            match socket.recv_from(&mut buf) {
                Ok((len, from)) => {
                    if let Some((msg, token, payload)) = parse_packet(&buf[..len]) {
                    if token != bits.token {
                        continue;
                    }
                    last_peer = Instant::now();
                    *bits.peer_seen.lock().unwrap() = Some(Instant::now());
                        match msg {
                            MSG_HELLO if bits.role == PairRole::Host => {
                                *bits.peer.lock().unwrap() = Some(from);
                                if let Ok(clone) = socket.try_clone() {
                                    *bits.reply.lock().unwrap() = Some(clone);
                                }
                                let character = character_byte(*bits.host_character.lock().unwrap());
                                send_on(socket, &bits.token, MSG_WELCOME, &[character], from);
                                let state = bits.local_state.lock().unwrap().as_byte();
                                send_on(socket, &bits.token, MSG_STATE, &[state], from);
                                let changed = {
                                    let mut phase = bits.phase.lock().unwrap();
                                    let changed = *phase != PairPhase::Connected;
                                    *phase = PairPhase::Connected;
                                    *bits.detail.lock().unwrap() =
                                        "对方已坐到旁边。".into();
                                    changed
                                };
                                if changed {
                                    emit_pair_snapshot(&app, &bits);
                                }
                            }
                            MSG_WELCOME if bits.role == PairRole::Guest => {
                                if let Some(byte) = payload.first().copied() {
                                    *bits.host_character.lock().unwrap() = character_name(byte);
                                }
                                *bits.peer.lock().unwrap() = Some(from);
                                if let Ok(clone) = socket.try_clone() {
                                    *bits.reply.lock().unwrap() = Some(clone);
                                }
                                *bits.phase.lock().unwrap() = PairPhase::Connected;
                                *bits.detail.lock().unwrap() = "已找到对方，坐到旁边了。".into();
                                let state = bits.local_state.lock().unwrap().as_byte();
                                send_on(socket, &bits.token, MSG_STATE, &[state], from);
                                emit_pair_snapshot(&app, &bits);
                                let _ = app.emit(
                                    "pair-host-character",
                                    other_character(*bits.host_character.lock().unwrap()),
                                );
                            }
                            MSG_STATE | MSG_KEEP => {
                                if let Some(state) =
                                    payload.first().copied().and_then(CoarseState::from_byte)
                                {
                                    *bits.peer_state.lock().unwrap() = state;
                                    if *bits.phase.lock().unwrap() != PairPhase::Connected {
                                        *bits.phase.lock().unwrap() = PairPhase::Connected;
                                        *bits.detail.lock().unwrap() =
                                            "已与对方结伴。".into();
                                        *bits.peer.lock().unwrap() = Some(from);
                                        if let Ok(clone) = socket.try_clone() {
                                            *bits.reply.lock().unwrap() = Some(clone);
                                        }
                                        emit_pair_snapshot(&app, &bits);
                                    } else if state != last_emitted_peer {
                                        last_emitted_peer = state;
                                        let _ = app.emit("pair-peer-state", state);
                                        emit_pair_snapshot(&app, &bits);
                                    }
                                }
                            }
                            MSG_HOST_CHARACTER if bits.role == PairRole::Guest => {
                                if let Some(byte) = payload.first().copied() {
                                    let host = character_name(byte);
                                    *bits.host_character.lock().unwrap() = host;
                                    let _ = app.emit("pair-host-character", other_character(host));
                                    emit_pair_snapshot(&app, &bits);
                                }
                            }
                            MSG_RUB => {
                                if payload.len() >= 3 {
                                    let _ = app.emit(
                                        "pair-rub",
                                        RubEvent {
                                            x: payload[0] as i8 as f32,
                                            y: payload[1] as i8 as f32,
                                            active: payload[2] != 0,
                                        },
                                    );
                                }
                            }
                            MSG_BYE => {
                                *bits.peer.lock().unwrap() = None;
                                *bits.reply.lock().unwrap() = None;
                                if bits.role == PairRole::Host {
                                    *bits.phase.lock().unwrap() = PairPhase::Waiting;
                                    *bits.detail.lock().unwrap() =
                                        "对方离开了，工位号还在，可以再来。".into();
                                    emit_pair_snapshot(&app, &bits);
                                } else {
                                    *bits.phase.lock().unwrap() = PairPhase::Idle;
                                    *bits.detail.lock().unwrap() = "对方已离开。".into();
                                    clear_saved_pair(&app);
                                    emit_status(
                                        &app,
                                        PairEvent {
                                            phase: PairRolePhase::Idle,
                                            role: None,
                                            code: None,
                                            detail: "对方已离开。".into(),
                                            peer_state: None,
                                            host_character: None,
                                            remaining_secs: None,
                                            can_host: can_host_now(),
                                            peer_age_secs: None,
                                        },
                                    );
                                    bits.stop.store(true, Ordering::Relaxed);
                                    break;
                                }
                            }
                            _ => {}
                        }
                    }
                }
                Err(error)
                    if error.kind() == std::io::ErrorKind::WouldBlock
                        || error.kind() == std::io::ErrorKind::TimedOut => {}
                Err(_) => {}
            }
        }

        let phase = *bits.phase.lock().unwrap();
        if bits.role == PairRole::Guest && phase == PairPhase::Waiting {
            if last_send.elapsed() >= Duration::from_secs(2) {
                let hello = packet(MSG_HELLO, &bits.token, &[]);
                for door in knock_doors(bits.started.elapsed()) {
                    let peer = match door {
                        KnockDoor::Advertised => bits.random_peer,
                        KnockDoor::Fixed => bits.fixed_peer,
                    };
                    if let Some(peer) = peer {
                        for socket in &bits.sockets {
                            let _ = socket.send_to(&hello, peer);
                        }
                    }
                }
                last_send = Instant::now();
            }
        } else if phase == PairPhase::Connected {
            if let Some(peer) = *bits.peer.lock().unwrap() {
                if last_send.elapsed() >= KEEP_INTERVAL {
                    let state = bits.local_state.lock().unwrap().as_byte();
                    if let Some(reply) = bits.reply.lock().unwrap().as_ref() {
                        send_on(reply, &bits.token, MSG_KEEP, &[state], peer);
                    } else {
                        for socket in &bits.sockets {
                            send_on(socket, &bits.token, MSG_KEEP, &[state], peer);
                        }
                    }
                    last_send = Instant::now();
                }
            }
        }

        if phase == PairPhase::Connected && last_peer.elapsed() >= PEER_TIMEOUT {
            *bits.phase.lock().unwrap() = PairPhase::Failed;
            *bits.detail.lock().unwrap() =
                "对方已失联。请让对方改成「我来等」，你改成「我去找」。".into();
            emit_pair_snapshot(&app, &bits);
            bits.stop.store(true, Ordering::Relaxed);
            break;
        }

        if phase == PairPhase::Waiting {
            match waiting_notice(bits.role, bits.started.elapsed()) {
                WaitNotice::Hint(text) if !wait_hinted => {
                    wait_hinted = true;
                    *bits.detail.lock().unwrap() = text.into();
                    emit_pair_snapshot(&app, &bits);
                }
                WaitNotice::Failed(text) if bits.role == PairRole::Guest => {
                    *bits.phase.lock().unwrap() = PairPhase::Failed;
                    *bits.detail.lock().unwrap() = text.into();
                    emit_pair_snapshot(&app, &bits);
                    bits.stop.store(true, Ordering::Relaxed);
                    break;
                }
                _ => {}
            }
        }

        thread::sleep(POLL_SLEEP);
    }
}

fn emit_pair_snapshot(app: &AppHandle, bits: &WorkerBits) {
    let phase = *bits.phase.lock().unwrap();
    let remaining = SESSION_TTL
        .checked_sub(bits.started.elapsed())
        .map(|d| d.as_secs());
    emit_status(
        app,
        PairEvent {
            phase: phase.into(),
            role: Some(bits.role),
            code: Some(bits.code.lock().unwrap().clone()),
            detail: bits.detail.lock().unwrap().clone(),
            peer_state: if phase == PairPhase::Connected {
                Some(*bits.peer_state.lock().unwrap())
            } else {
                None
            },
            host_character: Some(*bits.host_character.lock().unwrap()),
            remaining_secs: remaining,
            can_host: can_host_now(),
            peer_age_secs: bits
                .peer_seen
                .lock()
                .unwrap()
                .map(|seen| seen.elapsed().as_secs()),
        },
    );
}

fn clear_saved_pair(app: &AppHandle) {
    if let Some(desktop) = app.try_state::<crate::desktop::Desktop>() {
        desktop.clear_saved_pair();
    }
}

fn persist_pair(app: &AppHandle, saved: SavedPair) {
    if let Some(desktop) = app.try_state::<crate::desktop::Desktop>() {
        desktop.save_pair(saved);
    }
}

fn persist_host_pair(
    app: &AppHandle,
    token: &[u8; TOKEN_LEN],
    port: u16,
    started_unix: u64,
    host_character: &str,
    code: &str,
) {
    persist_pair(
        app,
        SavedPair {
            role: "host".into(),
            token_hex: token_hex(token),
            port,
            started_unix,
            host_character: host_character.to_string(),
            code: code.to_string(),
        },
    );
}

fn persist_guest_pair(app: &AppHandle, code: &str, started_unix: u64) {
    if let Some(name) = npc_character(code) {
        persist_pair(
            app,
            SavedPair {
                role: "guest".into(),
                token_hex: String::new(),
                port: 0,
                started_unix,
                host_character: name.to_string(),
                code: code.trim().to_ascii_lowercase(),
            },
        );
        return;
    }
    let Ok((_ip, port, token)) = parse_code(code) else {
        return;
    };
    persist_pair(
        app,
        SavedPair {
            role: "guest".into(),
            token_hex: token_hex(&token),
            port,
            started_unix,
            host_character: String::new(),
            code: code.trim().to_string(),
        },
    );
}

fn idle_status(detail: impl Into<String>) -> PairStatus {
    PairStatus {
        phase: PairRolePhase::Idle,
        role: None,
        code: None,
        detail: detail.into(),
        peer_state: None,
        host_character: None,
        remaining_secs: None,
        can_host: can_host_now(),
        peer_age_secs: None,
    }
}

fn with_can_host(mut status: PairStatus) -> PairStatus {
    status.can_host = can_host_now();
    status
}

#[tauri::command]
pub fn get_pair_status(link: State<'_, PairLink>) -> PairStatus {
    with_can_host(get_pair_status_inner(&link))
}

fn publish_status(app: &AppHandle, link: &PairLink) -> PairStatus {
    let status = with_can_host(get_pair_status_inner(link));
    emit_status(
        app,
        PairEvent {
            phase: status.phase,
            role: status.role,
            code: status.code.clone(),
            detail: status.detail.clone(),
            peer_state: status.peer_state,
            host_character: status.host_character,
            remaining_secs: status.remaining_secs,
            can_host: status.can_host,
            peer_age_secs: status.peer_age_secs,
        },
    );
    status
}

fn get_pair_status_inner(link: &PairLink) -> PairStatus {
    let guard = link.session.lock().unwrap();
    if let Some(session) = guard.as_ref() {
        let phase = *session.phase.lock().unwrap();
        if session.stop.load(Ordering::Relaxed) && phase == PairPhase::Idle {
            return idle_status(session.detail.lock().unwrap().clone());
        }
        let event = status_from_session(session);
        return PairStatus {
            phase: event.phase,
            role: event.role,
            code: event.code,
            detail: event.detail,
            peer_state: event.peer_state,
            host_character: event.host_character,
            remaining_secs: event.remaining_secs,
            can_host: event.can_host,
            peer_age_secs: event.peer_age_secs,
        };
    }
    idle_status("尚未结伴。一个人挂工位号等，另一个人拿号找过来。")
}

fn keep_host_code(
    app: &AppHandle,
    link: &PairLink,
    ip: Ipv6Addr,
    host_character: &'static str,
) -> Result<PairStatus, String> {
    let port;
    let token;
    let started_unix;
    let code;
    {
        let mut guard = link.session.lock().unwrap();
        let session = guard.as_mut().ok_or("工位号已经不在了，请再挂一次。")?;
        port = session.port;
        token = session.token;
        started_unix = session.started_unix;
        code = encode_code(ip, port, &token);
        let address_changed = code != *session.code.lock().unwrap();
        *session.code.lock().unwrap() = code.clone();
        *session.bound_ip.lock().unwrap() = ip;
        *session.host_character.lock().unwrap() = host_character;
        if let Some(peer) = *session.peer.lock().unwrap() {
            send_via_session(
                session,
                MSG_HOST_CHARACTER,
                &[character_byte(host_character)],
                peer,
            );
        }
        if *session.phase.lock().unwrap() == PairPhase::AddressChanged {
            *session.phase.lock().unwrap() = if session.peer.lock().unwrap().is_some() {
                PairPhase::Connected
            } else {
                PairPhase::Waiting
            };
        }
        *session.detail.lock().unwrap() = if address_changed {
            "地址变了，请把工位号再发一次。端口没有换。".into()
        } else {
            "仍是原来的工位号，没有换。".into()
        };
    }
    persist_host_pair(app, &token, port, started_unix, host_character, &code);
    Ok(publish_status(app, link))
}

fn install_host_session(
    app: &AppHandle,
    link: &PairLink,
    sockets: Vec<UdpSocket>,
    ip: Ipv6Addr,
    port: u16,
    token: [u8; TOKEN_LEN],
    code: String,
    started: Instant,
    started_unix: u64,
    host_character: &'static str,
    detail: String,
) -> Result<PairStatus, String> {
    let mut guard = link.session.lock().unwrap();
    if let Some(mut previous) = guard.take() {
        if let Some(peer) = *previous.peer.lock().unwrap() {
            send_via_session(&previous, MSG_BYE, &[], peer);
        }
        stop_session(&mut previous);
    }

    let stop = Arc::new(AtomicBool::new(false));
    let peer = Arc::new(Mutex::new(None));
    let reply = Arc::new(Mutex::new(None));
    let phase = Arc::new(Mutex::new(PairPhase::Waiting));
    let detail = Arc::new(Mutex::new(detail));
    let local_state = Arc::new(Mutex::new(CoarseState::Idle));
    let peer_state = Arc::new(Mutex::new(CoarseState::Idle));
    let host_character_state = Arc::new(Mutex::new(host_character));
    let bound_ip = Arc::new(Mutex::new(ip));
    let code_state = Arc::new(Mutex::new(code.clone()));
    let peer_seen = Arc::new(Mutex::new(None));
    let worker_sockets = clone_sockets(&sockets)?;
    let worker = spawn_worker(
        app.clone(),
        WorkerBits {
            role: PairRole::Host,
            token,
            sockets: worker_sockets,
            bound_ip: bound_ip.clone(),
            advertised_port: port,
            code: code_state.clone(),
            started,
            stop: stop.clone(),
            peer: peer.clone(),
            reply: reply.clone(),
            phase: phase.clone(),
            detail: detail.clone(),
            local_state: local_state.clone(),
            peer_state: peer_state.clone(),
            host_character: host_character_state.clone(),
            peer_seen: peer_seen.clone(),
            random_peer: None,
            fixed_peer: None,
            npc: false,
        },
    );

    *guard = Some(LiveSession {
        role: PairRole::Host,
        token,
        sockets,
        bound_ip,
        port,
        code: code_state,
        started,
        started_unix,
        stop,
        worker: Some(worker),
        peer,
        reply,
        phase,
        detail,
        local_state,
        peer_state,
        host_character: host_character_state,
        peer_seen,
    });
    drop(guard);
    persist_host_pair(app, &token, port, started_unix, host_character, &code);
    Ok(publish_status(app, link))
}

#[tauri::command]
pub fn pair_create(app: AppHandle, link: State<'_, PairLink>, character: String) -> Result<PairStatus, String> {
    let ip = stable_global_ipv6().map_err(|_| {
        "这台电脑没有稳定的全球 IPv6，不能挂工位号。请让对方改成「我来等」，你改成「我去找」。"
            .to_string()
    })?;
    let host_character = if character == "布布" { "布布" } else { "一二" };
    let existing = {
        let guard = link.session.lock().unwrap();
        guard.as_ref().and_then(|session| {
            if session.role != PairRole::Host {
                return None;
            }
            let elapsed = now_unix().saturating_sub(session.started_unix);
            if elapsed >= SESSION_TTL.as_secs() {
                return None;
            }
            Some((
                session.stop.load(Ordering::Relaxed),
                session.port,
                session.token,
                session.started_unix,
                session.code.lock().unwrap().clone(),
            ))
        })
    };
    if let Some((stopped, port, token, started_unix, code)) = existing {
        if !stopped {
            return keep_host_code(&app, &link, ip, host_character);
        }
        return restart_host(
            app,
            link,
            SessionSnapshot {
                role: PairRole::Host,
                code,
                token,
                port,
                started_unix,
                host_character,
                stopped: true,
            },
        );
    }

    let (sockets, port) = bind_host_doors(None)?;
    let token = random_token();
    let code = encode_code(ip, port, &token);
    let started_unix = now_unix();
    install_host_session(
        &app,
        &link,
        sockets,
        ip,
        port,
        token,
        code,
        Instant::now(),
        started_unix,
        host_character,
        "工位号已挂出，等对方过来。若系统问是否允许 YIERBUBU 接受连入，请选允许。".into(),
    )
}

#[tauri::command]
pub fn pair_reset(app: AppHandle, link: State<'_, PairLink>, character: String) -> Result<PairStatus, String> {
    let ip = stable_global_ipv6().map_err(|_| "这台电脑没有稳定的全球 IPv6，不能重置工位号。".to_string())?;
    let host_character = if character == "布布" { "布布" } else { "一二" };
    let (sockets, port) = bind_host_doors(None)?;
    let token = random_token();
    let code = encode_code(ip, port, &token);
    install_host_session(
        &app,
        &link,
        sockets,
        ip,
        port,
        token,
        code,
        Instant::now(),
        now_unix(),
        host_character,
        "工位号已重置。".into(),
    )
}

fn start_npc(
    app: AppHandle,
    link: State<'_, PairLink>,
    code: String,
    name: &'static str,
) -> Result<PairStatus, String> {
    let mut guard = link.session.lock().unwrap();
    if let Some(mut previous) = guard.take() {
        if let Some(peer) = *previous.peer.lock().unwrap() {
            send_via_session(&previous, MSG_BYE, &[], peer);
        }
        stop_session(&mut previous);
    }

    let state = random_coarse();
    let stop = Arc::new(AtomicBool::new(false));
    let peer = Arc::new(Mutex::new(None));
    let reply = Arc::new(Mutex::new(None));
    let phase = Arc::new(Mutex::new(PairPhase::Connected));
    let detail = Arc::new(Mutex::new("已假定连接。".into()));
    let local_state = Arc::new(Mutex::new(CoarseState::Idle));
    let peer_state = Arc::new(Mutex::new(state));
    let host_character_state = Arc::new(Mutex::new(name));
    let bound_ip = Arc::new(Mutex::new(Ipv6Addr::UNSPECIFIED));
    let code_state = Arc::new(Mutex::new(code.clone()));
    let peer_seen = Arc::new(Mutex::new(Some(Instant::now())));
    let started = Instant::now();
    let started_unix = now_unix();
    let token = [0u8; TOKEN_LEN];
    let worker = spawn_worker(
        app.clone(),
        WorkerBits {
            role: PairRole::Guest,
            token,
            sockets: Vec::new(),
            bound_ip: bound_ip.clone(),
            advertised_port: 0,
            code: code_state.clone(),
            started,
            stop: stop.clone(),
            peer: peer.clone(),
            reply: reply.clone(),
            phase: phase.clone(),
            detail: detail.clone(),
            local_state: local_state.clone(),
            peer_state: peer_state.clone(),
            host_character: host_character_state.clone(),
            peer_seen: peer_seen.clone(),
            random_peer: None,
            fixed_peer: None,
            npc: true,
        },
    );
    *guard = Some(LiveSession {
        role: PairRole::Guest,
        token,
        sockets: Vec::new(),
        bound_ip,
        port: 0,
        code: code_state,
        started,
        started_unix,
        stop,
        worker: Some(worker),
        peer,
        reply,
        phase,
        detail,
        local_state,
        peer_state,
        host_character: host_character_state,
        peer_seen,
    });
    drop(guard);
    persist_guest_pair(&app, &code, started_unix);
    let _ = app.emit("pair-peer-state", state);
    Ok(publish_status(&app, &link))
}

#[tauri::command]
pub fn pair_join(app: AppHandle, link: State<'_, PairLink>, code: String) -> Result<PairStatus, String> {
    if let Some(name) = npc_character(&code) {
        return start_npc(app, link, code.trim().to_ascii_lowercase(), name);
    }
    let (ip, port, token) = parse_code(&code)?;
    let trimmed = code.trim().to_string();
    {
        let guard = link.session.lock().unwrap();
        if let Some(session) = guard.as_ref() {
            if session.role == PairRole::Guest
                && session.token == token
                && !session.stop.load(Ordering::Relaxed)
            {
                let random_peer = SocketAddr::V6(SocketAddrV6::new(ip, port, 0, 0));
                let fixed_peer = SocketAddr::V6(SocketAddrV6::new(ip, FIXED_PORT, 0, 0));
                for socket in &session.sockets {
                    send_on(socket, &session.token, MSG_HELLO, &[], random_peer);
                    send_on(socket, &session.token, MSG_HELLO, &[], fixed_peer);
                }
                let connected = *session.phase.lock().unwrap() == PairPhase::Connected;
                if !connected {
                    *session.phase.lock().unwrap() = PairPhase::Waiting;
                }
                *session.detail.lock().unwrap() = if connected {
                    "仍连着对方，工位号没有换。".into()
                } else {
                    "正在用原来的工位号去找，没有换号。".into()
                };
                drop(guard);
                return Ok(publish_status(&app, &link));
            }
        }
    }

    let socket = bind_guest()?;
    let random_peer = SocketAddr::V6(SocketAddrV6::new(ip, port, 0, 0));
    let fixed_peer = SocketAddr::V6(SocketAddrV6::new(ip, FIXED_PORT, 0, 0));
    let started_unix = now_unix();

    let mut guard = link.session.lock().unwrap();
    if let Some(mut previous) = guard.take() {
        let same_guest = previous.role == PairRole::Guest && previous.token == token;
        if !same_guest {
            if let Some(peer) = *previous.peer.lock().unwrap() {
                send_via_session(&previous, MSG_BYE, &[], peer);
            }
        }
        stop_session(&mut previous);
    }

    let stop = Arc::new(AtomicBool::new(false));
    let peer_slot = Arc::new(Mutex::new(None));
    let reply = Arc::new(Mutex::new(None));
    let phase = Arc::new(Mutex::new(PairPhase::Waiting));
    let detail = Arc::new(Mutex::new("正在去对方工位…".into()));
    let local_state = Arc::new(Mutex::new(CoarseState::Idle));
    let peer_state = Arc::new(Mutex::new(CoarseState::Idle));
    let host_character_state = Arc::new(Mutex::new("一二"));
    let started = Instant::now();
    let bound_ip = Arc::new(Mutex::new(Ipv6Addr::UNSPECIFIED));
    let code_state = Arc::new(Mutex::new(trimmed.clone()));
    let peer_seen = Arc::new(Mutex::new(None));
    let sockets = vec![socket];
    let worker_sockets = clone_sockets(&sockets)?;
    let worker = spawn_worker(
        app.clone(),
        WorkerBits {
            role: PairRole::Guest,
            token,
            sockets: worker_sockets,
            bound_ip: bound_ip.clone(),
            advertised_port: port,
            code: code_state.clone(),
            started,
            stop: stop.clone(),
            peer: peer_slot.clone(),
            reply: reply.clone(),
            phase: phase.clone(),
            detail: detail.clone(),
            local_state: local_state.clone(),
            peer_state: peer_state.clone(),
            host_character: host_character_state.clone(),
            peer_seen: peer_seen.clone(),
            random_peer: Some(random_peer),
            fixed_peer: Some(fixed_peer),
            npc: false,
        },
    );

    *guard = Some(LiveSession {
        role: PairRole::Guest,
        token,
        sockets,
        bound_ip,
        port,
        code: code_state,
        started,
        started_unix,
        stop,
        worker: Some(worker),
        peer: peer_slot,
        reply,
        phase,
        detail,
        local_state,
        peer_state,
        host_character: host_character_state,
        peer_seen,
    });
    drop(guard);
    persist_guest_pair(&app, &trimmed, started_unix);
    Ok(publish_status(&app, &link))
}

struct SessionSnapshot {
    role: PairRole,
    code: String,
    token: [u8; TOKEN_LEN],
    port: u16,
    started_unix: u64,
    host_character: &'static str,
    stopped: bool,
}

#[tauri::command]
pub fn pair_retry(app: AppHandle, link: State<'_, PairLink>) -> Result<PairStatus, String> {
    let snapshot = {
        let guard = link.session.lock().unwrap();
        let session = guard
            .as_ref()
            .ok_or("还没有工位号。请先「我来等」或「我去找」。")?;
        let host_character = *session.host_character.lock().unwrap();
        let code = session.code.lock().unwrap().clone();
        let stopped = session.stop.load(Ordering::Relaxed);
        SessionSnapshot {
            role: session.role,
            code,
            token: session.token,
            port: session.port,
            started_unix: session.started_unix,
            host_character,
            stopped,
        }
    };
    if !snapshot.stopped {
        return nudge_live(app, link);
    }
    match snapshot.role {
        PairRole::Guest => pair_join(app, link, snapshot.code),
        PairRole::Host => restart_host(app, link, snapshot),
    }
}

fn nudge_live(app: AppHandle, link: State<'_, PairLink>) -> Result<PairStatus, String> {
    {
        let guard = link.session.lock().unwrap();
        let session = guard.as_ref().ok_or("还没有连接对象。")?;
        if session.role == PairRole::Guest {
            if let Ok((ip, port, _)) = parse_code(&session.code.lock().unwrap()) {
                let random_peer = SocketAddr::V6(SocketAddrV6::new(ip, port, 0, 0));
                let fixed_peer = SocketAddr::V6(SocketAddrV6::new(ip, FIXED_PORT, 0, 0));
                for socket in &session.sockets {
                    send_on(socket, &session.token, MSG_HELLO, &[], random_peer);
                    send_on(socket, &session.token, MSG_HELLO, &[], fixed_peer);
                }
            }
            let connected = *session.phase.lock().unwrap() == PairPhase::Connected;
            if !connected {
                *session.phase.lock().unwrap() = PairPhase::Waiting;
            }
            *session.detail.lock().unwrap() = if connected {
                "仍连着对方，工位号没有换。".into()
            } else {
                "正在用原来的工位号去找，没有换号。".into()
            };
        } else {
            *session.detail.lock().unwrap() = "工位号还挂着，没有换。".into();
        }
    }
    Ok(publish_status(&app, &link))
}

fn restart_host(
    app: AppHandle,
    link: State<'_, PairLink>,
    snapshot: SessionSnapshot,
) -> Result<PairStatus, String> {
    let elapsed = now_unix().saturating_sub(snapshot.started_unix);
    if elapsed >= SESSION_TTL.as_secs() {
        return Err("工位号已满约 48 小时。请先摘掉，再挂一块新的。".into());
    }
    let ip = stable_global_ipv6()?;
    {
        let mut guard = link.session.lock().unwrap();
        if let Some(mut previous) = guard.take() {
            stop_session(&mut previous);
        }
    }
    let (sockets, port) = bind_host_doors(Some(snapshot.port))?;
    let code = encode_code(ip, port, &snapshot.token);
    let address_changed = code != snapshot.code;
    let started = Instant::now()
        .checked_sub(Duration::from_secs(elapsed))
        .unwrap_or_else(Instant::now);
    let detail = if address_changed {
        "地址变了，请再复制一次工位号。端口没有换。"
    } else {
        "已在原来的工位号上重新等待。"
    };
    install_host_session(
        &app,
        &link,
        sockets,
        ip,
        port,
        snapshot.token,
        code,
        started,
        snapshot.started_unix,
        snapshot.host_character,
        detail.into(),
    )
}

#[tauri::command]
pub fn pair_refresh(app: AppHandle, link: State<'_, PairLink>) -> Result<PairStatus, String> {
    {
        let guard = link.session.lock().unwrap();
        if let Some(session) = guard.as_ref() {
            if !session.stop.load(Ordering::Relaxed) {
                if npc_character(&session.code.lock().unwrap()).is_some() {
                    let state = random_coarse();
                    *session.peer_state.lock().unwrap() = state;
                    *session.peer_seen.lock().unwrap() = Some(Instant::now());
                    drop(guard);
                    let _ = app.emit("pair-peer-state", state);
                    return Ok(publish_status(&app, &link));
                }
                if session.role == PairRole::Guest {
                    if let Ok((ip, port, _)) = parse_code(&session.code.lock().unwrap()) {
                        let random_peer = SocketAddr::V6(SocketAddrV6::new(ip, port, 0, 0));
                        let fixed_peer = SocketAddr::V6(SocketAddrV6::new(ip, FIXED_PORT, 0, 0));
                        for socket in &session.sockets {
                            send_on(socket, &session.token, MSG_HELLO, &[], random_peer);
                            send_on(socket, &session.token, MSG_HELLO, &[], fixed_peer);
                        }
                    }
                } else if let Some(peer) = *session.peer.lock().unwrap() {
                    let state = session.local_state.lock().unwrap().as_byte();
                    send_via_session(session, MSG_KEEP, &[state], peer);
                }
            }
        }
    }
    Ok(publish_status(&app, &link))
}

#[tauri::command]
pub fn pair_disconnect(app: AppHandle, link: State<'_, PairLink>) -> Result<PairStatus, String> {
    let host = {
        let guard = link.session.lock().unwrap();
        guard.as_ref().is_some_and(|session| session.role == PairRole::Host)
    };
    if host {
        let guard = link.session.lock().unwrap();
        if let Some(session) = guard.as_ref() {
            if let Some(peer) = *session.peer.lock().unwrap() {
                send_via_session(session, MSG_BYE, &[], peer);
            }
            *session.peer.lock().unwrap() = None;
            *session.reply.lock().unwrap() = None;
            *session.phase.lock().unwrap() = PairPhase::Waiting;
            *session.detail.lock().unwrap() = "已断开。".into();
            *session.peer_state.lock().unwrap() = CoarseState::Idle;
            *session.peer_seen.lock().unwrap() = None;
        }
        drop(guard);
        return Ok(publish_status(&app, &link));
    }
    let mut guard = link.session.lock().unwrap();
    if let Some(mut session) = guard.take() {
        if let Some(peer) = *session.peer.lock().unwrap() {
            send_via_session(&session, MSG_BYE, &[], peer);
        }
        stop_session(&mut session);
    }
    drop(guard);
    clear_saved_pair(&app);
    let status = idle_status("已离开。工位号已摘掉。");
    emit_status(
        &app,
        PairEvent {
            phase: status.phase,
            role: None,
            code: None,
            detail: status.detail.clone(),
            peer_state: None,
            host_character: None,
            remaining_secs: None,
            can_host: status.can_host,
            peer_age_secs: None,
        },
    );
    Ok(status)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RubEvent {
    x: f32,
    y: f32,
    active: bool,
}

fn rub_payload(x: i16, y: i16, active: bool) -> [u8; 3] {
    [
        x.clamp(-120, 120) as i8 as u8,
        y.clamp(-120, 120) as i8 as u8,
        u8::from(active),
    ]
}

#[tauri::command]
pub fn pair_set_rub(
    link: State<'_, PairLink>,
    x: i16,
    y: i16,
    active: bool,
) -> Result<(), String> {
    let guard = link.session.lock().unwrap();
    let Some(session) = guard.as_ref() else {
        return Ok(());
    };
    if npc_character(&session.code.lock().unwrap()).is_some() {
        return Ok(());
    }
    if let Some(peer) = *session.peer.lock().unwrap() {
        send_via_session(session, MSG_RUB, &rub_payload(x, y, active), peer);
    }
    Ok(())
}

#[tauri::command]
pub fn pair_set_local_state(
    app: AppHandle,
    link: State<'_, PairLink>,
    state: CoarseState,
) -> Result<(), String> {
    let guard = link.session.lock().unwrap();
    let Some(session) = guard.as_ref() else {
        return Ok(());
    };
    let previous = *session.local_state.lock().unwrap();
    if previous == state {
        return Ok(());
    }
    *session.local_state.lock().unwrap() = state;
    if let Some(peer) = *session.peer.lock().unwrap() {
        send_via_session(session, MSG_STATE, &[state.as_byte()], peer);
    }
    drop(guard);
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn pair_set_host_character(
    app: AppHandle,
    link: State<'_, PairLink>,
    character: String,
) -> Result<(), String> {
    let guard = link.session.lock().unwrap();
    let Some(session) = guard.as_ref() else {
        return Ok(());
    };
    if session.role != PairRole::Host {
        return Ok(());
    }
    let name: &'static str = if character == "布布" { "布布" } else { "一二" };
    *session.host_character.lock().unwrap() = name;
    if let Some(peer) = *session.peer.lock().unwrap() {
        send_via_session(session, MSG_HOST_CHARACTER, &[character_byte(name)], peer);
    }
    let code = session.code.lock().unwrap().clone();
    persist_host_pair(
        &app,
        &session.token,
        session.port,
        session.started_unix,
        name,
        &code,
    );
    Ok(())
}

pub fn resume_saved_pair(app: &AppHandle, saved: SavedPair) {
    let role = if saved_is_guest(&saved.role) {
        "guest"
    } else {
        "host"
    };
    let elapsed = now_unix().saturating_sub(saved.started_unix);
    if elapsed >= SESSION_TTL.as_secs() {
        clear_saved_pair(app);
        return;
    }
    if role == "guest" {
        let code = if saved.code.trim().is_empty() {
            return;
        } else {
            saved.code.clone()
        };
        let link = app.state::<PairLink>();
        let _ = pair_join(app.clone(), link, code);
        return;
    }

    let Ok(token) = parse_token_hex(&saved.token_hex).ok_or(()) else {
        return;
    };
    let Ok(ip) = stable_global_ipv6() else {
        return;
    };
    let Ok((sockets, port)) = bind_host_doors(Some(saved.port)) else {
        return;
    };
    let code = encode_code(ip, port, &token);
    let host_character = if saved.host_character == "布布" {
        "布布"
    } else {
        "一二"
    };
    let started = Instant::now()
        .checked_sub(Duration::from_secs(elapsed))
        .unwrap_or_else(Instant::now);
    let link = app.state::<PairLink>();
    let _ = install_host_session(
        app,
        &link,
        sockets,
        ip,
        port,
        token,
        code,
        started,
        saved.started_unix,
        host_character,
        "已恢复工位号，可继续复制发给对方。".into(),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_token() -> [u8; TOKEN_LEN] {
        [1, 2, 3, 4, 5, 6, 7, 8]
    }

    #[test]
    fn desk_code_round_trips_and_keeps_the_port_when_the_address_changes() {
        let token = sample_token();
        let original = encode_code("2001:db8::1".parse().unwrap(), 54321, &token);
        let (ip, port, parsed) = parse_code(&format!("  {original}\n")).unwrap();
        assert_eq!(ip, "2001:db8::1".parse::<Ipv6Addr>().unwrap());
        assert_eq!(port, 54321);
        assert_eq!(parsed, token);
        assert!(!original.contains(&format!(":{FIXED_PORT}/")));

        let refreshed = encode_code("2001:db8::2".parse().unwrap(), port, &parsed);
        let (_, next_port, next_token) = parse_code(&refreshed).unwrap();
        assert_eq!(next_port, 54321);
        assert_eq!(next_token, token);
        assert_ne!(refreshed, original);
    }

    #[test]
    fn desk_code_rejects_unusable_addresses_and_broken_text() {
        let token = token_hex(&sample_token());
        assert!(parse_code(&format!("yb1-[fe80::1]:54321/{token}")).is_err());
        assert!(parse_code(&format!("yb1-[::1]:54321/{token}")).is_err());
        assert!(parse_code(&format!("yb1-[2001:db8::1]:0/{token}")).is_err());
        assert!(parse_code("yb1-2001:db8::1:54321/abcd").is_err());
        assert!(parse_code("desk-2001:db8::1").is_err());
    }

    #[test]
    fn a_new_desk_never_advertises_the_fixed_door_and_a_saved_port_cannot_change() {
        assert!(choose_advertised_port(None, FIXED_PORT).is_err());
        assert!(choose_advertised_port(None, 0).is_err());
        assert_eq!(choose_advertised_port(None, 54321).unwrap(), 54321);
        assert_eq!(choose_advertised_port(Some(54321), 54321).unwrap(), 54321);
        assert!(choose_advertised_port(Some(54321), 54322).is_err());
        assert!(choose_advertised_port(Some(54321), FIXED_PORT).is_err());
    }

    #[test]
    fn guest_knocks_the_advertised_door_before_the_fixed_door() {
        assert_eq!(knock_doors(Duration::from_secs(0)), &[KnockDoor::Advertised]);
        assert_eq!(
            knock_doors(FIXED_KNOCK_AFTER - Duration::from_millis(1)),
            &[KnockDoor::Advertised]
        );
        assert_eq!(
            knock_doors(FIXED_KNOCK_AFTER),
            &[KnockDoor::Advertised, KnockDoor::Fixed]
        );
    }

    #[test]
    fn waiting_too_long_asks_to_swap_roles_without_a_new_code() {
        assert!(matches!(
            waiting_notice(PairRole::Guest, Duration::from_secs(19)),
            WaitNotice::None
        ));
        match waiting_notice(PairRole::Guest, Duration::from_secs(20)) {
            WaitNotice::Hint(text) => assert!(text.contains("你的工位号") && !text.contains("重新生成")),
            other => panic!("expected hint, got {other:?}"),
        }
        match waiting_notice(PairRole::Guest, Duration::from_secs(30)) {
            WaitNotice::Failed(text) => assert!(text.contains("你的工位号")),
            other => panic!("expected failure, got {other:?}"),
        }
        assert!(matches!(
            waiting_notice(PairRole::Host, Duration::from_secs(30)),
            WaitNotice::Hint(_)
        ));
    }

    #[test]
    fn ipv6_check_text_does_not_claim_inbound_and_blocks_hosting_without_a_global_address() {
        let missing = describe_ipv6_check(false, None, Err("超时"));
        assert!(missing.contains("不能挂工位号"));
        assert!(missing.contains("看不出对方能不能敲进来"));
        assert!(missing.contains("test-ipv6.com"));

        let ready = describe_ipv6_check(true, Some("2001:db8::1"), Ok("外网 IPv6 出站可用。"));
        assert!(ready.contains("可以挂工位号"));
        assert!(ready.contains("出站"));
        assert!(!ready.contains("入站已通"));
    }

    #[test]
    fn yier_and_bubu_choose_who_sits_beside_you() {
        assert_eq!(npc_character("yier"), Some("一二"));
        assert_eq!(npc_character(" Bubu "), Some("布布"));
        assert_eq!(npc_character("YIER"), Some("一二"));
        assert_eq!(npc_character("yb1-[2001:db8::1]:1/0102030405060708"), None);
    }

    #[test]
    fn older_saves_without_a_role_stay_on_the_host_desk() {
        assert!(!saved_is_guest(""));
        assert!(!saved_is_guest("host"));
        assert!(saved_is_guest("guest"));
    }

    #[test]
    fn coarse_state_bytes_round_trip() {
        for state in [CoarseState::Idle, CoarseState::Typing, CoarseState::Playing] {
            assert_eq!(CoarseState::from_byte(state.as_byte()), Some(state));
        }
        assert_eq!(CoarseState::from_byte(9), None);
    }
}
