import type { Status } from '../../../packages/core/src/index.ts';

export type Locale = 'ko' | 'en';

const STORAGE_KEY = 'orca.widget.lang';

export const translations = {
  ko: {
    'view.deck': 'Deck',
    'view.flow': 'Flow',
    'view.deckTitle': 'Bot Launchpad',
    'view.flowTitle': '작업 순서도',
    'action.refresh': '새로고침',
    'action.settings': '설정',
    'action.disconnect': '연결 해제',
    'action.openRemote': '원격 Orca 열기',
    'action.openDemo': '데모 열기',
    'action.close': '닫기',
    'action.closeBoard': '보드 닫기',
    'action.connectServer': '서버 연결',
    'action.tryDemo': '데모로 먼저 둘러보기',
    'action.sendReply': '응답 보내기',
    'action.sending': '확인 중…',
    'action.applyStatus': '상태 적용',
    'action.allFlows': '전체 세션',
    'action.handoffsOnly': '핸드오프만',
    'badge.usbConnected': 'USB · 브리지 연결',
    'badge.usbWaiting': 'USB · 연결 대기',
    'badge.demo': 'DEMO · 합성 데이터',
    'badge.live': 'ORCA · 읽기 전용',
    'badge.remoteWaiting': 'ORCA · 연결 대기',
    'badge.remoteConnected': 'ORCA · 원격 연결',
    'badge.webAuth': 'WEB · HTTPS 로그인 필요',
    'desc.usbWaiting': 'PC에서 USB 브리지를 시작하고 케이블을 연결하세요.',
    'desc.viewerWaiting': 'Orca Activity Deck 소유자가 Orca 서버에 연결하면 Items가 표시됩니다.',
    'desc.demo': '원본 Orca에 연결되지 않았습니다. 이 화면의 변경은 앱 메모리에만 적용됩니다.',
    'desc.live': '이 컴퓨터에서 실행 중인 Orca의 Items를 읽습니다.',
    'desc.remoteWaiting': 'Tailscale에 연결된 Orca 서버를 추가하세요.',
    'desc.webAuth': 'Orca Activity Deck 서버 계정으로 로그인하세요.',
    'hint.usb': 'PC에서 npm run bridge:usb와 npm run bridge:adb를 실행하세요. 휴대전화의 Wi-Fi와 모바일 데이터는 꺼도 됩니다.',
    'hint.viewer': '연결 상태를 자동으로 확인합니다. 새로고침으로 바로 확인할 수도 있습니다.',
    'hint.demo': '데모 응답과 상태 변경은 합성 Items에 적용됩니다.',
    'hint.live': '응답과 상태 변경은 원본 Orca에서 처리합니다.',
    'hint.remote': '선택형 질문에 답하거나 Item의 상태를 변경할 수 있습니다.',
    'hint.ephemeral': ' 이 연결은 앱을 닫으면 종료됩니다.',
    'state.usbWaiting': 'USB 브리지 · 연결 대기',
    'state.usbConnected': 'USB 브리지 연결됨 · {address}',
    'state.demo': 'DEMO · 합성 데이터',
    'state.live': '로컬 Orca · 읽기 전용',
    'state.remoteWaiting': '원격 Orca · 연결 대기',
    'state.remoteConnected': '원격 연결됨 · {address}',
    'settings.eyebrow': 'Orca Activity Deck',
    'settings.title': '연결 및 환경 설정',
    'onboarding.usbTitle': 'USB 브리지로 오프라인 연결',
    'onboarding.viewerTitle': 'Orca 서버 연결 대기',
    'onboarding.eyebrow': 'ONBOARDING · STEP BY STEP',
    'onboarding.title': 'Orca 서버 연결 시작하기',
    'onboarding.lead': 'Orca 런타임에 연결하면 봇별 런치패드와 세션 플로우가 즉시 활성화됩니다.',
    'onboarding.step1Title': '네트워크 · 경로 확인',
    'onboarding.step1Body': 'Tailscale(tailscale ip -4) 또는 사설망으로 서버와 연결하세요. Android는 USB 케이블 오프라인 연결도 가능합니다.',
    'onboarding.step2Title': '런타임 페어링 링크 발급',
    'onboarding.step2Body': '서버 Orca Settings → Remote Orca Servers 또는 orca-ide pair --address TailscaleIP:6768로 링크를 복사하세요.',
    'onboarding.step3Title': '연결 및 전체화면 진입',
    'onboarding.step3Body': '아래 입력란에 링크를 붙여 넣고 연결하면 Deck과 Flow 화면이 활성화됩니다.',
    'tab.connection': '연결',
    'tab.display': '화면 · 언어',
    'tab.diagnostics': '진단 · 명령',
    'settings.currentStatus': '현재 연결 상태',
    'settings.pairLinkLabel': 'Orca 페어링 링크',
    'settings.pairOverrideLabel': '서버 주소 덮어쓰기 (선택 · Tailscale IP:포트)',
    'settings.pairOverridePlaceholder': '예: 100.64.1.20:6768 또는 host.tailnet.ts.net:6768',
    'settings.guideSummary': 'Orca 연결 가이드',
    'settings.languageLabel': '언어 / Language',
    'settings.padSizeLabel': '런치패드 패드 크기',
    'settings.padCompact': '컴팩트',
    'settings.padNormal': '표준',
    'settings.padLarge': '크게',
    'settings.glowLabel': '네온 글로우 강도',
    'settings.glowNeon': '네온 강조',
    'settings.glowSubtle': '절제',
    'settings.legendLabel': '상태별 패드 테두리 범례',
    'legend.needsYou': '레인보우 네온 · 응답 대기 최우선',
    'legend.inProgress': '네온 시안 · Bot 작업 실행 중',
    'legend.waiting': '네온 앰버 · 대기 사유 보유',
    'legend.planned': '네온 바이올렛 · 대기열 예정',
    'legend.closed': '딥 슬레이트 · 완료/종료 항목',
    'diag.lead': '터미널에서 아래 명령으로 Tailscale IP, Orca 포트, 페어링 링크와 USB 브리지를 즉시 진단할 수 있습니다.',
    'diag.cmdEnv': '환경 · 포트 진단',
    'diag.cmdPair': 'Linux 페어링 링크 발급',
    'diag.cmdUsb': 'Android USB 브리지 실행',
    'diag.cmdCert': '브라우저 HTTPS 인증서',
    'kpi.scope': '상태별 건수 · Bot 필터 기준',
    'kpi.partialScope': '상태별 건수 · Bot 필터 기준 (일부만 확인됨)',
    'kpi.all': '전체',
    'filter.bot': 'Bot',
    'filter.allBots': '모든 Bot',
    'filter.status': '상태',
    'filter.allStatuses': '모든 상태',
    'status.needs_you': 'Needs you',
    'status.in_progress': '진행 중',
    'status.waiting': '대기',
    'status.planned': '예정',
    'status.closed': '종료',
    'status.doneAction': '완료',
    'pad.replyNeeded': '응답 필요',
    'pad.hasReason': '사유',
    'list.count': '표시 {count}개',
    'list.countUnknown': '표시 —',
    'list.loadingDemo': '데모 Items 불러오는 중…',
    'list.loadingLive': 'Orca Items 불러오는 중…',
    'list.empty': '조건에 맞는 Item이 없습니다.',
    'list.noPrev': '이전 결과가 없습니다.',
    'list.lastSync': '동기화 {time}',
    'list.partial': ' · 일부 Bot 실패 또는 결과 한도',
    'detail.eyebrow': 'PAD INSPECTOR',
    'detail.title': '상세',
    'detail.loading': '상세 조회 중…',
    'detail.empty': '패드나 플로우 노드를 누르면 상세 내용과 가능한 동작이 표시됩니다.',
    'detail.meta': 'UID {uid} · 버전 {version} · 갱신 {time}',
    'detail.waitingReason': '대기 사유 · {note}',
    'detail.locked': '이 Item의 이전 요청 결과가 확인되지 않았습니다. 새 요청은 차단됩니다.',
    'detail.readOnlyPrompt': '응답은 원본 Orca에서 처리해 주세요.',
    'detail.demoStatusHeading': '데모 상태 변경',
    'detail.statusHeading': '상태 변경',
    'detail.nextStatus': '새 상태',
    'detail.selectStatus': '상태 선택',
    'detail.waitingNoteLabel': '대기 사유',
    'detail.closedDemo': '종료된 Item에는 가능한 데모 동작이 없습니다.',
    'detail.sessionHeading': '세션 · 봇 핸드오프 흐름',
    'detail.sessionLabel': '세션',
    'detail.handoffFrom': '전달받음',
    'detail.handoffTo': '전달함',
    'flow.handoffCount': '인계 연결 {count}개',
    'flow.fromBot': '{bot}에서 받음',
    'flow.toBot': '{bot}으로 전달',
    'flow.outsideScope': '현재 보기에 없는 Item',
    'flow.unknownItem': '상대 Item 정보 없음',
    'flow.unlinked': '인계 연결이 확인되지 않은 작업',
    'flow.noHandoffs': '확인된 인계 연결이 없습니다.',
    'flow.noItems': '현재 보기에 표시할 Item이 없습니다.',
    'connect.usbDisconnected': 'USB 연결을 해제했습니다. 케이블과 포트를 확인해 다시 연결하세요.',
    'connect.usbFailed': 'USB 브리지에 연결하지 못했습니다.',
    'connect.connecting': '연결 중…',
    'connect.disconnected': '연결을 해제했습니다. 새 페어링 링크를 입력해 다른 서버에 연결할 수 있습니다.',
    'connect.disconnectFailed': '연결 해제에 실패했습니다.',
    'connect.pairFailed': 'Orca 연결에 실패했습니다.',
    'web.loginTitle': 'Orca Activity Deck 로그인',
    'web.username': '아이디',
    'web.password': '비밀번호',
    'web.signIn': '로그인',
    'web.signingIn': '로그인 중…',
    'web.signOut': '로그아웃'
  },
  en: {
    'view.deck': 'Deck',
    'view.flow': 'Flow',
    'view.deckTitle': 'Bot Launchpad',
    'view.flowTitle': 'Workflow diagram',
    'action.refresh': 'Refresh',
    'action.settings': 'Settings',
    'action.disconnect': 'Disconnect',
    'action.openRemote': 'Remote Orca',
    'action.openDemo': 'Open Demo',
    'action.close': 'Close',
    'action.closeBoard': 'Close',
    'action.connectServer': 'Connect Server',
    'action.tryDemo': 'Explore Demo First',
    'action.sendReply': 'Send Reply',
    'action.sending': 'Confirming…',
    'action.applyStatus': 'Apply Status',
    'action.allFlows': 'All Sessions',
    'action.handoffsOnly': 'Handoffs Only',
    'badge.usbConnected': 'USB · Bridge Connected',
    'badge.usbWaiting': 'USB · Waiting',
    'badge.demo': 'DEMO · Synthetic Data',
    'badge.live': 'ORCA · Read-Only',
    'badge.remoteWaiting': 'ORCA · Awaiting Connection',
    'badge.remoteConnected': 'ORCA · Remote Connected',
    'badge.webAuth': 'WEB · HTTPS Sign-in Required',
    'desc.usbWaiting': 'Start the USB bridge on your computer and connect the cable.',
    'desc.viewerWaiting': 'Items appear once the Orca Activity Deck owner connects to Orca.',
    'desc.demo': 'Not connected to a live Orca host. Changes stay in local app memory.',
    'desc.live': 'Reading Items from the local Orca runtime on this machine.',
    'desc.remoteWaiting': 'Connect an Orca server reachable via Tailscale or LAN.',
    'desc.webAuth': 'Sign in with your Orca Activity Deck account.',
    'hint.usb': 'Run npm run bridge:usb and npm run bridge:adb on your computer. The phone can stay offline.',
    'hint.viewer': 'The connection is checked automatically. You can also check it by refreshing.',
    'hint.demo': 'Demo replies and status changes apply only to synthetic Items.',
    'hint.live': 'Submit replies and status changes in the primary Orca app.',
    'hint.remote': 'Answer single-choice prompts or transition Item statuses remotely.',
    'hint.ephemeral': ' This session ends when the app closes.',
    'state.usbWaiting': 'USB Bridge · Waiting',
    'state.usbConnected': 'USB Bridge Connected · {address}',
    'state.demo': 'DEMO · Synthetic Data',
    'state.live': 'Local Orca · Read-Only',
    'state.remoteWaiting': 'Remote Orca · Waiting',
    'state.remoteConnected': 'Connected · {address}',
    'settings.eyebrow': 'Orca Activity Deck',
    'settings.title': 'Connection & Preferences',
    'onboarding.usbTitle': 'Connect Offline via USB',
    'onboarding.viewerTitle': 'Waiting for the Orca Connection',
    'onboarding.eyebrow': 'ONBOARDING · STEP BY STEP',
    'onboarding.title': 'Connect Your Orca Server',
    'onboarding.lead': 'Once connected, your Bot Launchpad Deck and Session Flow activate immediately.',
    'onboarding.step1Title': 'Verify Network Path',
    'onboarding.step1Body': 'Connect both devices via Tailscale (tailscale ip -4) or LAN. Android also supports offline USB bridge mode.',
    'onboarding.step2Title': 'Issue Runtime Pairing Link',
    'onboarding.step2Body': 'Copy a runtime link from Orca Settings → Remote Orca Servers or run orca-ide pair --address TailscaleIP:6768.',
    'onboarding.step3Title': 'Connect & Launch Full-Screen',
    'onboarding.step3Body': 'Paste the link below to unlock both the Launchpad Deck and Bot-Session Flow views.',
    'tab.connection': 'Connection',
    'tab.display': 'Display & Language',
    'tab.diagnostics': 'Diagnostics',
    'settings.currentStatus': 'Connection State',
    'settings.pairLinkLabel': 'Orca Pairing Link',
    'settings.pairOverrideLabel': 'Endpoint Override (Optional · Tailscale IP:Port)',
    'settings.pairOverridePlaceholder': 'e.g. 100.64.1.20:6768 or host.tailnet.ts.net:6768',
    'settings.guideSummary': 'Orca Connection Guide',
    'settings.languageLabel': 'Language / 언어',
    'settings.padSizeLabel': 'Launchpad Pad Density',
    'settings.padCompact': 'Compact',
    'settings.padNormal': 'Standard',
    'settings.padLarge': 'Large',
    'settings.glowLabel': 'Neon Glow Intensity',
    'settings.glowNeon': 'Vibrant Neon',
    'settings.glowSubtle': 'Subtle',
    'settings.legendLabel': 'Status Neon Border Legend',
    'legend.needsYou': 'Rainbow Neon · Top priority reply needed',
    'legend.inProgress': 'Neon Cyan · Bot actively working',
    'legend.waiting': 'Neon Amber · Waiting with reason note',
    'legend.planned': 'Neon Violet · Queued / Planned',
    'legend.closed': 'Deep Slate · Completed / Closed',
    'diag.lead': 'Run these terminal commands to inspect Tailscale IP, Orca ports, pairing links, and USB bridge health.',
    'diag.cmdEnv': 'Environment & Port Diagnostics',
    'diag.cmdPair': 'Linux Runtime Pairing Link',
    'diag.cmdUsb': 'Android USB Bridge Startup',
    'diag.cmdCert': 'Browser HTTPS IP-SAN Cert',
    'kpi.scope': 'Status totals for the selected Bot scope',
    'kpi.partialScope': 'Status totals for the selected Bot scope (partial)',
    'kpi.all': 'All',
    'filter.bot': 'Bot',
    'filter.allBots': 'All Bots',
    'filter.status': 'Status',
    'filter.allStatuses': 'All Statuses',
    'status.needs_you': 'Needs you',
    'status.in_progress': 'In progress',
    'status.waiting': 'Waiting',
    'status.planned': 'Planned',
    'status.closed': 'Closed',
    'status.doneAction': 'Done',
    'pad.replyNeeded': 'Reply',
    'pad.hasReason': 'Note',
    'list.count': 'Showing {count} items',
    'list.countUnknown': 'Showing —',
    'list.loadingDemo': 'Loading demo Items…',
    'list.loadingLive': 'Loading Orca Items…',
    'list.empty': 'No Items match the current filters.',
    'list.noPrev': 'No previous results available.',
    'list.lastSync': 'Synced {time}',
    'list.partial': ' · Some Bots failed or hit page limit',
    'detail.eyebrow': 'PAD INSPECTOR',
    'detail.title': 'Details',
    'detail.loading': 'Loading details…',
    'detail.empty': 'Click any Launchpad pad or Flow node to inspect details and actions.',
    'detail.meta': 'UID {uid} · v{version} · Updated {time}',
    'detail.waitingReason': 'Waiting reason · {note}',
    'detail.locked': 'Previous request result is unknown. New writes are locked until verified.',
    'detail.readOnlyPrompt': 'Respond to this prompt inside the primary Orca app.',
    'detail.demoStatusHeading': 'Demo Status Transition',
    'detail.statusHeading': 'Change Status',
    'detail.nextStatus': 'Next status',
    'detail.selectStatus': 'Select status',
    'detail.waitingNoteLabel': 'Waiting reason',
    'detail.closedDemo': 'No further demo actions are available for closed Items.',
    'detail.sessionHeading': 'Session & Bot Handoff Trace',
    'detail.sessionLabel': 'Session',
    'detail.handoffFrom': 'Received from',
    'detail.handoffTo': 'Handed off to',
    'flow.handoffCount': 'Handoffs · {count}',
    'flow.fromBot': 'From {bot}',
    'flow.toBot': 'To {bot}',
    'flow.outsideScope': 'Item outside this view',
    'flow.unknownItem': 'Other Item unspecified',
    'flow.unlinked': 'Items with no recorded handoff',
    'flow.noHandoffs': 'No recorded handoffs match this view.',
    'flow.noItems': 'No Items match this view.',
    'connect.usbDisconnected': 'USB disconnected. Check the cable and port before reconnecting.',
    'connect.usbFailed': 'Could not connect to the USB bridge.',
    'connect.connecting': 'Connecting…',
    'connect.disconnected': 'Disconnected. Paste a new runtime pairing link to connect another server.',
    'connect.disconnectFailed': 'Failed to disconnect.',
    'connect.pairFailed': 'Failed to connect to Orca.',
    'web.loginTitle': 'Orca Activity Deck Sign In',
    'web.username': 'Username',
    'web.password': 'Password',
    'web.signIn': 'Sign In',
    'web.signingIn': 'Signing in…',
    'web.signOut': 'Sign Out'
  }
} as const;

export type TranslationKey = keyof typeof translations.ko;

let currentLocale: Locale = readStoredLocale();

function readStoredLocale(): Locale {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === 'en' || saved === 'ko') return saved;
  } catch {
    // Ignore storage access restrictions in sandboxed/private contexts.
  }
  return 'ko';
}

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): Locale {
  currentLocale = locale === 'en' ? 'en' : 'ko';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, currentLocale);
  } catch {
    // Ignore storage failures.
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLocale;
  }
  return currentLocale;
}

export function t(key: TranslationKey, vars?: Record<string, string | number>, locale: Locale = currentLocale): string {
  let template: string = translations[locale][key] ?? translations.ko[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
  }
  return template;
}

export function statusText(status: Status, locale: Locale = currentLocale): string {
  const keyMap: Record<Status, TranslationKey> = {
    needs_you: 'status.needs_you',
    in_progress: 'status.in_progress',
    waiting: 'status.waiting',
    planned: 'status.planned',
    closed: 'status.closed'
  };
  return t(keyMap[status], undefined, locale);
}

export function formatLocaleTime(value: string, locale: Locale = currentLocale): string {
  return new Date(value).toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR');
}

export function applyStaticTranslations(root: ParentNode = document, locale: Locale = currentLocale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach(node => {
    const key = node.dataset.i18n as TranslationKey | undefined;
    if (key && key in translations[locale]) {
      node.textContent = t(key, undefined, locale);
    }
  });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach(node => {
    const key = node.dataset.i18nPlaceholder as TranslationKey | undefined;
    if (key && key in translations[locale]) {
      node.placeholder = t(key, undefined, locale);
    }
  });
}
