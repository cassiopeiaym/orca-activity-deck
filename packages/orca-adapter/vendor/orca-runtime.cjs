// Generated from stablyai/orca v1.4.281. See ORCA-LICENSE.
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// orca-widget-entry.ts
var orca_widget_entry_exports = {};
__export(orca_widget_entry_exports, {
  exchangeRemotePairingTicket: () => exchangeRemotePairingTicket,
  pairedRuntimeConnectionFromOffer: () => pairedRuntimeConnectionFromOffer,
  parsePairingCode: () => parsePairingCode,
  sendRemoteRuntimeRequestOnSocket: () => sendRemoteRuntimeRequestOnSocket
});
module.exports = __toCommonJS(orca_widget_entry_exports);

// src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts
var z2 = __toESM(require("zod"));

// src/shared/remote-runtime/pairing/mobile-pairing-protocol-limits.ts
var PAIRING_CODE_MAX_CHARACTERS = 128 * 1024;
var PAIRING_INPUT_MAX_CHARACTERS = PAIRING_CODE_MAX_CHARACTERS + 1024;
var PAIRING_ENDPOINT_MAX_CHARACTERS = 16 * 1024;
var PAIRING_DEVICE_TOKEN_MAX_CHARACTERS = 64 * 1024;
var PAIRING_PUBLIC_KEY_MAX_CHARACTERS = 4 * 1024;
var PAIRING_RELAY_URL_MAX_CHARACTERS = 2048;

// src/shared/remote-runtime/host-status/runtime-host-descriptor.ts
var z = __toESM(require("zod"));
var RuntimeHostDescriptorSchema = z.object({
  installationId: z.string().regex(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/),
  machineBinding: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional()
});

// src/shared/schema/lazy-zod-schema.ts
var import_zod = require("zod");
var lazyResolvers = /* @__PURE__ */ new WeakMap();
function lazyZodSchema(factory) {
  let materialized;
  let maskedInternals;
  const resolve = () => {
    if (materialized === void 0) {
      materialized = factory();
      const meta = import_zod.globalRegistry.get(materialized);
      if (meta !== void 0) {
        import_zod.globalRegistry.add(proxy, meta);
      }
    }
    return materialized;
  };
  const internals = (schema) => {
    if (maskedInternals === void 0) {
      maskedInternals = new Proxy(schema._zod, {
        get(target, prop) {
          if (prop === "processJSONSchema") {
            return void 0;
          }
          return target[prop];
        },
        has(target, prop) {
          return prop === "processJSONSchema" ? false : Reflect.has(target, prop);
        }
      });
    }
    return maskedInternals;
  };
  const proxy = new Proxy(
    {},
    {
      get(_target, prop) {
        const schema = resolve();
        if (prop === "_zod") {
          return internals(schema);
        }
        const value = schema[prop];
        return typeof value === "function" ? value.bind(schema) : value;
      },
      has(_target, prop) {
        return Reflect.has(resolve(), prop);
      },
      ownKeys() {
        return Reflect.ownKeys(resolve());
      },
      getOwnPropertyDescriptor(_target, prop) {
        const descriptor = Reflect.getOwnPropertyDescriptor(resolve(), prop);
        return descriptor ? { ...descriptor, configurable: true } : void 0;
      },
      getPrototypeOf() {
        return Reflect.getPrototypeOf(resolve());
      }
    }
  );
  lazyResolvers.set(proxy, resolve);
  return proxy;
}

// src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts
var PAIRING_OFFER_VERSION = 2;
var PairingScopeSchema = lazyZodSchema(() => z2.enum(["mobile", "runtime"]));
var BASE64URL_16_PATTERN = /^[A-Za-z0-9_-]{16}$/;
var BASE64URL_43_PATTERN = /^[A-Za-z0-9_-]{43}$/;
var MAX_INVITE_TTL_MS = 10 * 60 * 1e3;
var INVITE_EXPIRY_CLOCK_SKEW_MS = 30 * 1e3;
function isCanonicalHttpsOrigin(value) {
  if (value.length > PAIRING_RELAY_URL_MAX_CHARACTERS || new TextEncoder().encode(value).length > PAIRING_RELAY_URL_MAX_CHARACTERS) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && value === parsed.origin;
  } catch {
    return false;
  }
}
function isCanonicalBase64Key(value) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    return false;
  }
  try {
    const decoded = atob(value);
    return decoded.length === 32 && btoa(decoded) === value;
  } catch {
    return false;
  }
}
var PAIRING_RELAY_OFFER_FIELDS = {
  v: lazyZodSchema(() => z2.literal(1)),
  directorUrl: lazyZodSchema(
    () => z2.string().min(1).refine(isCanonicalHttpsOrigin, "Expected canonical HTTPS origin")
  ),
  cellUrl: lazyZodSchema(
    () => z2.string().min(1).refine(isCanonicalHttpsOrigin, "Expected canonical HTTPS origin")
  ),
  assignmentEpoch: lazyZodSchema(() => z2.number().int().min(0).max(Number.MAX_SAFE_INTEGER)),
  relayHostId: lazyZodSchema(() => z2.string().regex(BASE64URL_16_PATTERN)),
  inviteToken: lazyZodSchema(() => z2.string().regex(BASE64URL_43_PATTERN)),
  e2eeFraming: lazyZodSchema(() => z2.literal(2))
};
function createPairingOfferSchema(now = () => Date.now()) {
  const relaySchema = z2.object({
    ...PAIRING_RELAY_OFFER_FIELDS,
    inviteExpiresAt: z2.number().int().refine((value) => {
      const currentTime = now();
      return value > currentTime && value <= currentTime + MAX_INVITE_TTL_MS + INVITE_EXPIRY_CLOCK_SKEW_MS;
    }, "Expected a future invite expiry no more than 10 minutes away")
  });
  return z2.object({
    v: z2.literal(PAIRING_OFFER_VERSION),
    endpoint: z2.string().min(1).max(PAIRING_ENDPOINT_MAX_CHARACTERS),
    deviceToken: z2.string().min(1).max(PAIRING_DEVICE_TOKEN_MAX_CHARACTERS),
    // Pairing pins the Curve25519 key; verify relayHostId from its decoded bytes later.
    publicKeyB64: z2.string().min(1).max(PAIRING_PUBLIC_KEY_MAX_CHARACTERS),
    pairedDeviceId: z2.string().min(1).max(128).optional(),
    scope: PairingScopeSchema.optional(),
    relay: relaySchema.optional(),
    // Why catch: a descriptor this build cannot read is dropped, never a reason to refuse pairing.
    hostDescriptor: RuntimeHostDescriptorSchema.optional().catch(void 0)
  }).superRefine((offer, ctx) => {
    if (offer.relay && offer.scope === "runtime") {
      ctx.addIssue({
        code: "custom",
        path: ["relay"],
        message: "Relay is invalid for runtime scope"
      });
    }
    if (offer.relay && !isCanonicalBase64Key(offer.publicKeyB64)) {
      ctx.addIssue({
        code: "custom",
        path: ["publicKeyB64"],
        message: "Relay offers require a canonical 32-byte public key"
      });
    }
  });
}
var PairingOfferSchema = lazyZodSchema(() => createPairingOfferSchema());

// src/shared/remote-runtime/pairing/mobile-pairing-base64.ts
function normalizePairingBase64(base64url) {
  if (base64url.length === 0 || base64url.length > PAIRING_CODE_MAX_CHARACTERS || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(base64url)) {
    throw new Error("Invalid pairing code");
  }
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (base64.length % 4 === 1) {
    throw new Error("Invalid pairing code");
  }
  return base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
}

// src/shared/remote-runtime/pairing/pairing.ts
function encodePairingOffer(offer) {
  const json = JSON.stringify(PairingOfferSchema.parse(offer));
  const base64url = Buffer.from(json, "utf-8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (base64url.length > PAIRING_CODE_MAX_CHARACTERS) {
    throw new Error("Pairing offer exceeds safe size");
  }
  return `orca://pair?code=${base64url}`;
}
function decodePairingOffer(url) {
  if (url.length > PAIRING_INPUT_MAX_CHARACTERS) {
    throw new Error("Invalid pairing URL: pairing code exceeds safe size");
  }
  const code = extractPairingCodeFromUrl(url);
  if (!code) {
    throw new Error("Invalid pairing URL: must start with orca://pair and include a pairing code");
  }
  return decodePairingBase64(code);
}
function extractPairingCodeFromUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "orca:" || parsed.hostname !== "pair") {
    return null;
  }
  if (parsed.pathname !== "" && parsed.pathname !== "/") {
    return null;
  }
  const code = parsed.searchParams.get("code");
  if (code) {
    return code;
  }
  return parsed.hash ? parsed.hash.slice(1) || null : null;
}
function parsePairingCode(input) {
  if (input.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null;
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  try {
    if (trimmed.toLowerCase().startsWith("orca://")) {
      return decodePairingOffer(trimmed);
    }
    return decodePairingBase64(trimmed);
  } catch {
    return null;
  }
}
function decodePairingBase64(base64url) {
  const base64 = normalizePairingBase64(base64url);
  const json = typeof Buffer === "undefined" ? new TextDecoder().decode(
    Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
  ) : Buffer.from(base64, "base64").toString("utf-8");
  return PairingOfferSchema.parse(JSON.parse(json));
}

// src/shared/remote-runtime/pairing/paired-runtime-connection.ts
function pairedRuntimeConnectionFromOffer(offer) {
  return {
    endpoint: offer.endpoint,
    hostPublicKeyB64: offer.publicKeyB64,
    credential: { kind: "token", deviceToken: offer.deviceToken },
    ...offer.pairedDeviceId ? { pairedDeviceId: offer.pairedDeviceId } : {}
  };
}

// src/shared/remote-runtime/pairing/ticket-exchange-capability.ts
var PAIRING_TICKET_EXCHANGE_RUNTIME_CAPABILITY = "pairing.ticket-exchange.v1";
var EXCHANGE_PAIRING_TICKET_METHOD = "pairing.exchangeTicket";

// src/shared/remote-runtime/requests/remote-runtime-request-socket.ts
var import_ws = __toESM(require("ws"));

// src/shared/concurrency/abort-signal-reason.ts
var normalizedAbortReasons = /* @__PURE__ */ new WeakMap();
function abortSignalReason(signal) {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  let reason = normalizedAbortReasons.get(signal);
  if (!reason) {
    reason = Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
    normalizedAbortReasons.set(signal, reason);
  }
  return reason;
}
function throwIfSignalAborted(signal) {
  if (signal?.aborted) {
    throw abortSignalReason(signal);
  }
}

// src/shared/agent-session/background-tasks/agent-session-background-task-child-views-capability.ts
var AGENT_SESSION_BACKGROUND_TASK_CHILD_VIEWS_CAPABILITY = "agent-session.background-task-child-views.v1";

// src/shared/agent-session/capabilities/agent-session-runtime-capabilities.ts
var AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY = "agent-session.session-boundary.v1";
var AGENT_SESSION_TURN_ITEM_CAPABILITY = "agent-session.turn-item.v1";
var AGENT_SESSION_BACKGROUND_TASK_STOP_CAPABILITY = "agent-session.background-task-stop.v1";
var AGENT_SESSION_BACKGROUND_TASK_ROW_STOP_CAPABILITY = "agent-session.background-task-row-stop.v1";

// src/shared/automations/automation-runtime-capabilities.ts
var AUTOMATION_OWNER_FENCING_RUNTIME_CAPABILITY = "automation.owner-fencing.v1";
var AUTOMATION_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY = "automation.create-idempotency.v1";
var AUTOMATION_RUNTIME_CLIENT_CAPABILITIES = [
  AUTOMATION_OWNER_FENCING_RUNTIME_CAPABILITY,
  AUTOMATION_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY
];

// src/shared/workspace-attachments/workspace-attachment-capabilities.ts
var WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY = "worktree.linked-items.v1";
var WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY = "worktree.linked-items-delta.v1";
var WORKSPACE_ATTACHMENT_RUNTIME_CAPABILITIES = [
  WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY,
  WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY
];

// src/shared/sidebar-list/feed/sidebar-inputs-switch.ts
var ORCA_SIDEBAR_INPUTS_IS_MAIN = (
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- undeclared outside electron-vite builds; a bare read throws.
  typeof ORCA_SIDEBAR_INPUTS !== "undefined" && ORCA_SIDEBAR_INPUTS === "main"
);

// src/shared/remote-runtime/protocol/worktree-runtime-capabilities.ts
var WORKTREE_RENAME_ERROR_DISMISS_RUNTIME_CAPABILITY = "worktree.rename-error-dismiss.v1";
var WORKTREE_AUTO_NAME_ACTIONS_RUNTIME_CAPABILITY = "worktree.auto-name-actions.v1";
var WORKTREE_OPEN_EXISTING_BRANCH_RUNTIME_CAPABILITY = "worktree.open-existing-branch.v1";
var WORKTREE_OPEN_EXISTING_BRANCH_V2_RUNTIME_CAPABILITY = "worktree.open-existing-branch.v2";
var WORKTREE_OPEN_EXISTING_BRANCH_V2_REQUEST_RUNTIME_CAPABILITY = "worktree.open-existing-branch.v2-request.v1";
var PROJECT_HOST_SETUP_RUNTIME_CAPABILITY = "project-host-setup.v1";
var PROJECT_HOST_SETUP_HOST_TARGET_RUNTIME_CAPABILITY = "project-host-setup.host-target.v1";
var WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY = "workspace-run-context.v1";
var WORKTREE_PROVISIONED_ROOT_RUNTIME_CAPABILITY = "worktree.provisioned-root.v1";
var WORKTREE_LINKED_WORK_ITEM_CONTEXT_RUNTIME_CAPABILITY = "worktree.linked-work-item-context.v1";
var WORKTREE_GITHUB_PR_SUPPRESSION_RUNTIME_CAPABILITY = "worktree.github-pr-suppression.v1";
var REPO_SEARCH_QUALIFIED_REFS_RUNTIME_CAPABILITY = "repo.search-qualified-refs.v1";
var REPO_SEARCH_CANONICAL_REFS_RUNTIME_CAPABILITY = "repo.search-canonical-refs.v1";
var FOLDER_WORKSPACE_PATH_STATUS_RUNTIME_CAPABILITY = "folder-workspace.path-status.v1";
var FOLDER_WORKSPACE_UNIQUE_ID_MUTATION_RUNTIME_CAPABILITY = "folder-workspace.unique-id-mutation.v1";
var WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY = "worktree.create-idempotency.v1";
var WORKTREE_CREATE_HOST_OWNED_SETTINGS_RUNTIME_CAPABILITY = "worktree.create.host-owned-settings.v1";
var WORKTREE_REMOVE_BRANCH_POLICY_RUNTIME_CAPABILITY = "worktree.remove-branch-policy.v1";
var WORKTREE_ARCHIVE_FAILURE_BLOCKING_RUNTIME_CAPABILITY = "worktree.archive-failure-blocking.v1";
var WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY = "worktree.visibility-defaults.v1";
var WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY = "worktree.visibility-source-defaults.v1";
var WORKTREE_CLIENT_AUTOMATION_PROVENANCE_RUNTIME_CAPABILITY = "worktree.create.client-automation-provenance.v1";
var WORKTREE_CREATE_AGENT_OPTIONS_RUNTIME_CAPABILITY = "worktree.create-agent-options.v1";
var WORKTREE_CROSS_STORE_LINEAGE_RUNTIME_CAPABILITY = "worktree.lineage.crossMachine";
var WORKTREE_SET_FOLDER_PARENT_RUNTIME_CAPABILITY = "worktree.set.folder-parent.v1";
var WORKSPACE_SELECTOR_FOLDER_MATCH_RUNTIME_CAPABILITY = "workspace-selector.folder-match.v1";
var WORKTREE_RUN_APPROVED_SETUP_RUNTIME_CAPABILITY = "worktree.run-approved-setup.v1";
var WORKTREE_FOLDER_SETUP_RUNTIME_CAPABILITY = "worktree.folder-setup.v1";
var PROJECT_GROUP_FOLDER_SETUP_RUNTIME_CAPABILITY = "projectGroup.folder-setup.v1";
var PROJECT_GROUP_FOLDER_ARCHIVE_RUNTIME_CAPABILITY = "projectGroup.folder-archive.v1";
var WORKTREE_CREATE_EXACT_NAME_RUNTIME_CAPABILITY = "worktree.create.exact-name.v1";
var WORKTREE_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY = "worktree.rows-changed-event.v1";
var WORKTREE_RUNTIME_CAPABILITIES = [
  WORKTREE_CREATE_AGENT_OPTIONS_RUNTIME_CAPABILITY,
  WORKTREE_RENAME_ERROR_DISMISS_RUNTIME_CAPABILITY,
  WORKTREE_AUTO_NAME_ACTIONS_RUNTIME_CAPABILITY,
  WORKTREE_OPEN_EXISTING_BRANCH_RUNTIME_CAPABILITY,
  WORKTREE_OPEN_EXISTING_BRANCH_V2_RUNTIME_CAPABILITY,
  WORKTREE_OPEN_EXISTING_BRANCH_V2_REQUEST_RUNTIME_CAPABILITY,
  PROJECT_HOST_SETUP_RUNTIME_CAPABILITY,
  PROJECT_HOST_SETUP_HOST_TARGET_RUNTIME_CAPABILITY,
  WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY,
  WORKTREE_PROVISIONED_ROOT_RUNTIME_CAPABILITY,
  WORKTREE_LINKED_WORK_ITEM_CONTEXT_RUNTIME_CAPABILITY,
  ...WORKSPACE_ATTACHMENT_RUNTIME_CAPABILITIES,
  WORKTREE_GITHUB_PR_SUPPRESSION_RUNTIME_CAPABILITY,
  REPO_SEARCH_QUALIFIED_REFS_RUNTIME_CAPABILITY,
  FOLDER_WORKSPACE_PATH_STATUS_RUNTIME_CAPABILITY,
  FOLDER_WORKSPACE_UNIQUE_ID_MUTATION_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_HOST_OWNED_SETTINGS_RUNTIME_CAPABILITY,
  WORKTREE_ARCHIVE_FAILURE_BLOCKING_RUNTIME_CAPABILITY,
  WORKTREE_REMOVE_BRANCH_POLICY_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY,
  WORKTREE_CLIENT_AUTOMATION_PROVENANCE_RUNTIME_CAPABILITY,
  WORKTREE_CROSS_STORE_LINEAGE_RUNTIME_CAPABILITY,
  WORKTREE_SET_FOLDER_PARENT_RUNTIME_CAPABILITY,
  WORKSPACE_SELECTOR_FOLDER_MATCH_RUNTIME_CAPABILITY,
  WORKTREE_RUN_APPROVED_SETUP_RUNTIME_CAPABILITY,
  WORKTREE_FOLDER_SETUP_RUNTIME_CAPABILITY,
  PROJECT_GROUP_FOLDER_SETUP_RUNTIME_CAPABILITY,
  PROJECT_GROUP_FOLDER_ARCHIVE_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_EXACT_NAME_RUNTIME_CAPABILITY,
  ...ORCA_SIDEBAR_INPUTS_IS_MAIN ? [] : [WORKTREE_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY]
];

// src/shared/remote-runtime/protocol/session-tabs-runtime-capabilities.ts
var SESSION_TAB_CLOSE_INTENT_RUNTIME_CAPABILITY = "session-tabs.close-intent.v1";
var SESSION_TABS_AUTHORITATIVE_INVENTORY_RUNTIME_CAPABILITY = "session-tabs.authoritative-inventory.v1";

// src/shared/terminal/quick-commands/terminal-quick-command-capabilities.ts
var TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY = "terminal.quick-commands.v1";
var TERMINAL_QUICK_COMMAND_LONG_PROMPTS_RUNTIME_CAPABILITY = "terminal.quick-commands.long-prompts.v1";
var TERMINAL_QUICK_COMMAND_LARGE_LISTS_RUNTIME_CAPABILITY = "terminal.quick-commands.large-lists.v1";
var TERMINAL_QUICK_COMMAND_RUNTIME_CAPABILITIES = [
  TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY,
  TERMINAL_QUICK_COMMAND_LONG_PROMPTS_RUNTIME_CAPABILITY,
  TERMINAL_QUICK_COMMAND_LARGE_LISTS_RUNTIME_CAPABILITY
];

// src/shared/skills/capabilities/skill-install-capability.ts
var SKILL_INSTALL_RESULT_V2_CAPABILITY = "skills.install-result.v2";

// src/shared/agent-launch/contracts/agent-launch-runtime-capability.ts
var AGENT_LAUNCH_RUNTIME_CAPABILITY = "agent.launch.v2";

// src/shared/execution-host/execution-host.ts
var LOCAL_EXECUTION_HOST_ID = "local";
var LOCAL_PARSED_EXECUTION_HOST = Object.freeze({
  kind: "local",
  id: LOCAL_EXECUTION_HOST_ID
});

// src/shared/bot-runtime-capabilities.ts
var BOTS_ITEM_WAITING_CAPABILITY = "bots.item-waiting.v1";

// src/shared/remote-runtime/pairing/device-key-capability.ts
var E2EE_V2_TOKEN_CAPABILITIES_RUNTIME_CAPABILITY = "pairing.e2ee-v2-token-capabilities.v1";

// src/shared/file-write/staged-file-save.ts
var STAGED_FILE_SAVE_METHODS = {
  begin: "files.saveBegin",
  chunk: "files.saveChunk",
  commit: "files.saveCommit",
  abort: "files.saveAbort"
};
var STAGED_FILE_UPLOAD_METHODS = {
  begin: "files.uploadBegin",
  chunk: STAGED_FILE_SAVE_METHODS.chunk,
  commit: "files.uploadCommit",
  abort: STAGED_FILE_SAVE_METHODS.abort
};
var STAGED_FILE_SAVE_CHUNK_BYTES = 384 * 1024;
var STAGED_FILE_SAVE_LIMITS = {
  // The largest file the editor opens from a remote host (PAGED_REMOTE_FILE_MAX_BYTES); uploads share it.
  maxBytesPerSave: 50 * 1024 * 1024,
  maxSavesPerConnection: 2,
  maxBytesPerConnection: 100 * 1024 * 1024,
  maxSavesPerHost: 8,
  // A save no chunk has touched for this long is dropped with its temp.
  idleMs: 2 * 60 * 1e3
};

// src/shared/file-write/file-bytes-write.ts
var FILE_BYTES_WRITE_CHUNK_BYTES = 384 * 1024;

// src/shared/app-lifecycle/presence/desktop-client-presence.ts
var NOTIFICATIONS_DESKTOP_PRESENCE_RUNTIME_CAPABILITY = "notifications.desktop-presence.v1";
var DESKTOP_PRESENCE_REPORT_INTERVAL_MS = 3e4;
var DESKTOP_PRESENCE_TTL_MS = 3 * DESKTOP_PRESENCE_REPORT_INTERVAL_MS;

// src/shared/remote-runtime/pairing/delegated-mobile-device-contract.ts
var z3 = __toESM(require("zod"));
var DELEGATED_MOBILE_DEVICES_RUNTIME_CAPABILITY = "pairing.delegated-mobile-devices.v1";
var DELEGATED_MOBILE_DEVICE_SYNC_ORIGIN_RUNTIME_CAPABILITY = "pairing.delegated-mobile-devices-origin.v1";
var DELEGATED_MOBILE_DEVICE_SYNC_MAX_PHONES = 32;
var DELEGATED_PHONE_NAME_MAX_CHARS = 128;
var DelegatedPhoneSchema = lazyZodSchema(
  () => z3.object({
    phoneKey: z3.string().min(1).max(128),
    name: z3.string().min(1).max(DELEGATED_PHONE_NAME_MAX_CHARS)
  }).strict()
);
var DelegatedMobileDeviceSyncParamsSchema = lazyZodSchema(
  () => z3.object({
    phones: z3.array(DelegatedPhoneSchema).max(DELEGATED_MOBILE_DEVICE_SYNC_MAX_PHONES).refine((phones) => new Set(phones.map((phone) => phone.phoneKey)).size === phones.length, {
      message: "duplicate phoneKey"
    }),
    // The syncing desktop installation: only its phones are dropped, whichever row minted them.
    clientInstanceId: z3.string().min(1).max(128).optional()
  }).strict()
);

// src/shared/remote-runtime/relay/mobile-desktop-relay-contract.ts
var MOBILE_DESKTOP_RELAY_RUNTIME_CAPABILITY = "mobile.desktop-relay.v1";
var MOBILE_RELAY_HOST_WORKTREE_DELTAS_RUNTIME_CAPABILITY = "mobile.relay-host-worktree-deltas.v1";
var MOBILE_RELAY_HOSTS_CHANGED_EVENT_RUNTIME_CAPABILITY = "mobile.relay-hosts-changed-event.v1";
var MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY = "mobile.relay-host-rows-changed-event.v1";
var MOBILE_RELAY_RUNTIME_CAPABILITIES = [
  DELEGATED_MOBILE_DEVICES_RUNTIME_CAPABILITY,
  DELEGATED_MOBILE_DEVICE_SYNC_ORIGIN_RUNTIME_CAPABILITY,
  MOBILE_DESKTOP_RELAY_RUNTIME_CAPABILITY,
  MOBILE_RELAY_HOST_WORKTREE_DELTAS_RUNTIME_CAPABILITY,
  MOBILE_RELAY_HOSTS_CHANGED_EVENT_RUNTIME_CAPABILITY,
  MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY
];

// src/shared/remote-runtime/protocol/mobile-runtime-capabilities.ts
var NOTIFICATIONS_REMOTE_PUSH_RUNTIME_CAPABILITY = "notifications.remote-push.v1";
var NOTIFICATIONS_PUSH_COVERAGE_RUNTIME_CAPABILITY = "notifications.push-coverage.v1";
var MOBILE_RUNTIME_CAPABILITIES = [
  "mobile.tasks.v1",
  NOTIFICATIONS_REMOTE_PUSH_RUNTIME_CAPABILITY,
  NOTIFICATIONS_DESKTOP_PRESENCE_RUNTIME_CAPABILITY,
  NOTIFICATIONS_PUSH_COVERAGE_RUNTIME_CAPABILITY,
  ...MOBILE_RELAY_RUNTIME_CAPABILITIES
];

// src/shared/github/attachments/image-attachment.ts
var GITHUB_IMAGE_ATTACHMENT_CAPABILITY = "github.image-attachments.v1";
var GITHUB_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

// src/shared/jira/jira-agent-capability.ts
var JIRA_AGENT_ACCESS_RUNTIME_CAPABILITY = "jira.agent-access.v1";

// src/shared/jira/jira-attachment-image.ts
var JIRA_IMAGE_CAPABILITY = "jira.attachment-images.v1";
var JIRA_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
var JIRA_IMAGE_CHUNK_BYTES = 64 * 1024;

// src/shared/jira/jira-detail-capabilities.ts
var JIRA_ISSUE_SUMMARY_RUNTIME_CAPABILITY = "jira.issue-summary-generation.v1";
var JIRA_USER_FIELDS_RUNTIME_CAPABILITY = "jira.user-fields.v1";
var JIRA_TRANSITION_FIELDS_RUNTIME_CAPABILITY = "jira.transition-fields.v1";
var JIRA_CURRENT_SPRINT_RUNTIME_CAPABILITY = "jira.current-sprint.v1";
var JIRA_DETAIL_RUNTIME_CAPABILITIES = [
  JIRA_USER_FIELDS_RUNTIME_CAPABILITY,
  JIRA_IMAGE_CAPABILITY,
  JIRA_ISSUE_SUMMARY_RUNTIME_CAPABILITY
];

// src/shared/jira/jira-quick-filters.ts
var JIRA_STATUS_FILTER_RUNTIME_CAPABILITY = "jira.issue-list-statuses.v1";

// src/shared/jira/jira-saved-filter-capability.ts
var JIRA_SAVED_FILTER_RUNTIME_CAPABILITY = "jira.saved-filter-state.v1";

// src/shared/work-items/task-source-runtime-capabilities.ts
var TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY = "task-source-context.v1";
var GITHUB_CANONICAL_DETAILS_RUNTIME_CAPABILITY = "github.canonical-details.v1";
var GITHUB_EXACT_DETAILS_READ_INTENT_RUNTIME_CAPABILITY = "github.exact-details-read-intent.v1";
var GITHUB_ACCOUNT_EXPECTATION_RUNTIME_CAPABILITY = "github.account-expectation.v1";
var LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY = "linear.issue-attribute-filter.v1";
var TASK_SOURCE_RUNTIME_CAPABILITIES = [
  TASK_SOURCE_CONTEXT_RUNTIME_CAPABILITY,
  GITHUB_CANONICAL_DETAILS_RUNTIME_CAPABILITY,
  GITHUB_EXACT_DETAILS_READ_INTENT_RUNTIME_CAPABILITY,
  GITHUB_ACCOUNT_EXPECTATION_RUNTIME_CAPABILITY,
  GITHUB_IMAGE_ATTACHMENT_CAPABILITY,
  LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY,
  JIRA_TRANSITION_FIELDS_RUNTIME_CAPABILITY,
  JIRA_AGENT_ACCESS_RUNTIME_CAPABILITY,
  JIRA_CURRENT_SPRINT_RUNTIME_CAPABILITY,
  ...JIRA_DETAIL_RUNTIME_CAPABILITIES,
  JIRA_SAVED_FILTER_RUNTIME_CAPABILITY,
  JIRA_STATUS_FILTER_RUNTIME_CAPABILITY
];

// src/shared/terminal/runtime-policy/terminal-limit-policy.ts
var TERMINAL_LIMIT_RUNTIME_CAPABILITY = "terminal.limit-policy.v1";

// src/shared/text/utf8-byte-limits.ts
var MAX_UTF8_SCRATCH_BYTES = 1024 * 1024;
var utf8Encoder = new TextEncoder();
var utf8Scratch = new Uint8Array(0);

// src/shared/clipboard/clipboard-text.ts
var CLIPBOARD_TEXT_READ_MAX_BYTES = 16 * 1024 * 1024;
var CLIPBOARD_TEXT_WRITE_MAX_BYTES = 16 * 1024 * 1024;
var CLIPBOARD_TEXT_MEASURE_YIELD_CODE_UNITS = 256 * 1024;

// src/shared/terminal/input/terminal-input.ts
var TERMINAL_INPUT_CHUNK_MAX_BYTES = 16 * 1024;
var TERMINAL_INPUT_MAX_BYTES = 16 * 1024 * 1024;

// src/shared/terminal/input/terminal-ordered-input.ts
var TERMINAL_ORDERED_INPUT_CAPABILITY = "terminal.ordered-input.v1";
var TERMINAL_ORDERED_INPUT_MAX_BYTES = TERMINAL_INPUT_MAX_BYTES + 1024 * 1024;
var TERMINAL_ORDERED_INPUT_HOST_MAX_BYTES = 64 * 1024 * 1024;

// src/shared/program-status/protocol.ts
var PROGRAM_STATUS_OSC_PREFIX = "\x1B]7501;";
var PROGRAM_STATUS_RUNTIME_CAPABILITY = "terminal.program-status.v1";
var PROGRAM_STATUS_STATES = ["idle", "working", "done", "blocked", "error"];
var PROGRAM_STATUS_KINDS = ["permission", "question", "auth"];
var PROGRAM_STATUS_QUERY_REPLY = `${PROGRAM_STATUS_OSC_PREFIX}?:states=${PROGRAM_STATUS_STATES.join(",")}:kinds=${PROGRAM_STATUS_KINDS.join(",")}\x1B\\`;
var utf8Decoder = new TextDecoder("utf-8", { fatal: true });

// src/shared/terminal/runtime-policy/terminal-runtime-capabilities.ts
var TERMINAL_QUERY_REPLY_INPUT_RUNTIME_CAPABILITY = "terminal.query-reply-input.v1";
var TERMINAL_PROMPT_DELIVERY_RUNTIME_CAPABILITY = "terminal.prompt-delivery.v1";
var TERMINAL_PAIRED_PARKING_RUNTIME_CAPABILITY = "terminal.paired-parking.v1";
var AGENT_STATUS_TURN_END_RUNTIME_CAPABILITY = "agent-status.turn-ended-at.v1";
var TERMINAL_SPAWN_INTENT_RUNTIME_CAPABILITY = "terminal.spawn-intent.v1";
var TERMINAL_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY = "terminal.create-idempotency.v2";
var TERMINAL_CREATE_SHELL_SELECTION_RUNTIME_CAPABILITY = "terminal.create-shell-selection.v1";
var TERMINAL_SPLIT_RETRY_RUNTIME_CAPABILITY = "terminal.split-retry.v1";
var TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY = "terminal.send-approval-guard.v1";
var TERMINAL_RUNTIME_CAPABILITIES = [
  TERMINAL_ORDERED_INPUT_CAPABILITY,
  TERMINAL_LIMIT_RUNTIME_CAPABILITY,
  "terminal.binary-stream.v1",
  PROGRAM_STATUS_RUNTIME_CAPABILITY,
  "terminal.multiplex.v1",
  TERMINAL_QUERY_REPLY_INPUT_RUNTIME_CAPABILITY,
  TERMINAL_PROMPT_DELIVERY_RUNTIME_CAPABILITY,
  TERMINAL_PAIRED_PARKING_RUNTIME_CAPABILITY,
  AGENT_STATUS_TURN_END_RUNTIME_CAPABILITY,
  TERMINAL_SPAWN_INTENT_RUNTIME_CAPABILITY,
  ...TERMINAL_QUICK_COMMAND_RUNTIME_CAPABILITIES,
  TERMINAL_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY,
  TERMINAL_CREATE_SHELL_SELECTION_RUNTIME_CAPABILITY,
  TERMINAL_SPLIT_RETRY_RUNTIME_CAPABILITY,
  TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY
];

// src/shared/remote-runtime/protocol/protocol-version.ts
var NATIVE_REMOTE_RUNTIME_CLIENT_CAPABILITIES = [
  SESSION_TAB_CLOSE_INTENT_RUNTIME_CAPABILITY,
  AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY,
  WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY,
  WORKTREE_GITHUB_PR_SUPPRESSION_RUNTIME_CAPABILITY,
  REPO_SEARCH_QUALIFIED_REFS_RUNTIME_CAPABILITY,
  REPO_SEARCH_CANONICAL_REFS_RUNTIME_CAPABILITY,
  ...AUTOMATION_RUNTIME_CLIENT_CAPABILITIES,
  AGENT_LAUNCH_RUNTIME_CAPABILITY
];

// src/shared/worktree/metadata/workspace-unread-raise-capability.ts
var WORKSPACE_UNREAD_HOST_RAISES_CAPABILITY = "workspace-unread.host-raises.v1";

// src/shared/google/google-connect-types.ts
var GOOGLE_TRIGGERS_RUNTIME_CAPABILITY = "google.triggers.v1";

// src/shared/json-stream/node-bounded-json-stringify.ts
var JsonStringifyByteLimitError = class extends Error {
  constructor(observedBytes, maxBytes) {
    super(`JSON output exceeds ${maxBytes} bytes`);
    this.observedBytes = observedBytes;
    this.maxBytes = maxBytes;
    this.name = "JsonStringifyByteLimitError";
  }
  observedBytes;
  maxBytes;
};
function jsonStringBytes(value) {
  let bytes = 2;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13) {
      bytes += 2;
    } else if (code < 32) {
      bytes += 6;
    } else if (code <= 127) {
      bytes += 1;
    } else if (code <= 2047) {
      bytes += 2;
    } else if (code >= 55296 && code <= 56319) {
      const next = value.charCodeAt(index + 1);
      if (next >= 56320 && next <= 57343) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 6;
      }
    } else if (code >= 56320 && code <= 57343) {
      bytes += 6;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
function normalizedJsonValue(value, container) {
  const tag = value !== null && typeof value === "object" ? Object.prototype.toString.call(value) : "";
  if (tag === "[object Number]" || tag === "[object String]" || tag === "[object Boolean]") {
    return value.valueOf();
  }
  if (value === void 0 || typeof value === "function" || typeof value === "symbol") {
    return Array.isArray(container) ? null : void 0;
  }
  return value;
}
function primitiveJsonBytes(value) {
  if (value === null) {
    return 4;
  }
  if (typeof value === "string") {
    return jsonStringBytes(value);
  }
  if (typeof value === "boolean") {
    return value ? 4 : 5;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value).length : 4;
  }
  return null;
}
function rawJsonBytes(value) {
  const isRawJSON = JSON.isRawJSON;
  if (!isRawJSON?.(value)) {
    return null;
  }
  const rawJSON = value.rawJSON;
  return typeof rawJSON === "string" ? Buffer.byteLength(rawJSON, "utf8") : null;
}
function normalizedJsonIndent(space) {
  if (typeof space === "number") {
    const width = Number.isNaN(space) || space <= 0 ? 0 : Math.min(10, Math.trunc(space));
    return " ".repeat(width);
  }
  return typeof space === "string" ? space.slice(0, 10) : "";
}
function stringifyJsonWithinByteLimit(value, maxBytes, space) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("JSON byte limit must be a non-negative safe integer");
  }
  let bytes = 0;
  let root = true;
  const emittedProperties = /* @__PURE__ */ new WeakMap();
  const containerDepths = /* @__PURE__ */ new WeakMap();
  const indent = normalizedJsonIndent(space);
  const indentBytes = Buffer.byteLength(indent, "utf8");
  const addBytes = (count) => {
    bytes += count;
    if (bytes > maxBytes) {
      throw new JsonStringifyByteLimitError(bytes, maxBytes);
    }
  };
  const serialized = JSON.stringify(
    value,
    function(key, rawValue) {
      const normalized = normalizedJsonValue(rawValue, this);
      const isRoot = root;
      root = false;
      if (normalized === void 0) {
        return void 0;
      }
      if (!isRoot) {
        const emitted = emittedProperties.get(this) ?? 0;
        const parentDepth = containerDepths.get(this) ?? 0;
        if (indentBytes > 0) {
          if (emitted === 0) {
            addBytes(2 + indentBytes * (parentDepth * 2 + 1));
          } else {
            addBytes(2 + indentBytes * (parentDepth + 1));
          }
        } else if (emitted > 0) {
          addBytes(1);
        }
        if (!Array.isArray(this)) {
          addBytes(jsonStringBytes(key) + 1 + (indentBytes > 0 ? 1 : 0));
        }
        emittedProperties.set(this, emitted + 1);
      }
      const encodedBytes = rawJsonBytes(normalized) ?? primitiveJsonBytes(normalized);
      if (encodedBytes !== null) {
        addBytes(encodedBytes);
      } else if (normalized !== null && typeof normalized === "object") {
        addBytes(2);
        emittedProperties.set(normalized, 0);
        const parentDepth = isRoot ? -1 : containerDepths.get(this) ?? 0;
        containerDepths.set(normalized, parentDepth + 1);
      }
      return normalized;
    },
    space
  );
  if (serialized === void 0) {
    throw new TypeError("JSON value is not serializable");
  }
  const actualBytes = Buffer.byteLength(serialized, "utf8");
  if (actualBytes > maxBytes) {
    throw new JsonStringifyByteLimitError(actualBytes, maxBytes);
  }
  return { serialized, byteLength: actualBytes };
}

// src/shared/remote-runtime/remote-runtime-client-error.ts
var RemoteRuntimeClientError = class extends Error {
  code;
  /** Structured recovery data must survive the WebSocket adapter unchanged. */
  data;
  pairingStage;
  closeCode;
  constructor(code, message, details) {
    super(message);
    this.name = "RemoteRuntimeClientError";
    this.code = code;
    this.data = details?.data;
    this.pairingStage = details?.pairingStage;
    this.closeCode = details?.closeCode;
  }
};

// src/shared/remote-runtime/remote-runtime-memory-limits.ts
var REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES = 4 * 1024 * 1024;
var REMOTE_RUNTIME_MAX_INBOUND_FRAME_BYTES = 1024 * 1024;
var REMOTE_RUNTIME_MAX_SEALING_OVERHEAD_BYTES = 128;
var REMOTE_RUNTIME_MAX_INBOUND_REQUEST_JSON_BYTES = Math.floor(REMOTE_RUNTIME_MAX_INBOUND_FRAME_BYTES / 4) * 3 - REMOTE_RUNTIME_MAX_SEALING_OVERHEAD_BYTES;
var REMOTE_RUNTIME_MAX_FILE_WRITE_CONTENT_BYTES = 720 * 1024;
var REMOTE_RUNTIME_MAX_WEBSOCKET_FRAME_BYTES = 8 * 1024 * 1024 + 64;
var REMOTE_RUNTIME_MAX_SUBSCRIPTIONS = 256;
var REMOTE_RUNTIME_MAX_SUBSCRIPTION_PARAM_BYTES = 1024 * 1024;
var REMOTE_RUNTIME_MAX_RETAINED_SUBSCRIPTION_BYTES = 16 * 1024 * 1024;
var REMOTE_RUNTIME_MAX_PENDING_REQUESTS = 256;
var REMOTE_RUNTIME_MAX_PENDING_RPC_BYTES = 32 * 1024 * 1024;
var REMOTE_RUNTIME_MAX_PROCESS_PENDING_REQUESTS = REMOTE_RUNTIME_MAX_PENDING_REQUESTS * 2;
var REMOTE_RUNTIME_MAX_PROCESS_PENDING_RPC_BYTES = REMOTE_RUNTIME_MAX_PENDING_RPC_BYTES * 2;
var REMOTE_RUNTIME_MAX_READY_WAITERS = REMOTE_RUNTIME_MAX_PENDING_REQUESTS + REMOTE_RUNTIME_MAX_SUBSCRIPTIONS;
var REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES = 8 * 1024 * 1024;
function serializeRemoteRuntimePayload(value, maxBytes = REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES) {
  try {
    return stringifyJsonWithinByteLimit(value, maxBytes).serialized;
  } catch (error) {
    if (error instanceof JsonStringifyByteLimitError) {
      throw new RemoteRuntimeClientError(
        "invalid_argument",
        `Remote runtime JSON payload exceeds ${maxBytes} bytes.`
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new RemoteRuntimeClientError(
      "invalid_argument",
      `Remote runtime JSON payload could not be serialized: ${message}`
    );
  }
}
function serializeRemoteRuntimeRpcRequest(args) {
  return serializeRemoteRuntimePayload(
    {
      id: args.requestId,
      ...args.idlePassive ? { idlePassive: true } : {},
      deviceToken: args.deviceToken,
      method: args.method,
      params: args.params,
      orchestrationCapability: args.envelope?.orchestrationCapability,
      orchestrationContractVersion: args.envelope?.orchestrationContractVersion,
      orchestrationRequestId: args.envelope?.orchestrationRequestId,
      orchestrationPeerRun: args.envelope?.orchestrationPeerRun,
      compatibilityInvocationId: args.envelope?.compatibilityInvocationId,
      orchestrationCompatibilityEvidence: args.envelope?.orchestrationCompatibilityEvidence
    },
    args.maxBytes
  );
}
function retainedRemoteRuntimeJsonStringBytes(value) {
  return value.length * 3;
}

// src/shared/remote-runtime/e2ee/paired-e2ee-compressed-frame.ts
var COMPRESSED_FRAMES_CLIENT_CAPABILITY = "transport.compressed-frames.v1";
function compressedFramesDisabled() {
  return typeof process !== "undefined" && process.env?.ORCA_DISABLE_MOBILE_COMPRESSED_FRAMES === "1";
}
var COMPRESSED_FRAME_KIND = 122;
var HEADER_BYTES = 6;
var PAYLOAD_KIND_BYTES = { text: 1, binary: 2 };
function readCompressedFrame(frame) {
  if (frame.byteLength < HEADER_BYTES || frame[0] !== COMPRESSED_FRAME_KIND) {
    return null;
  }
  const payloadKind = frame[1] === PAYLOAD_KIND_BYTES.text ? "text" : frame[1] === PAYLOAD_KIND_BYTES.binary ? "binary" : null;
  if (!payloadKind) {
    return null;
  }
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  return {
    payloadKind,
    inflatedByteLength: view.getUint32(2, true),
    gzipped: frame.subarray(HEADER_BYTES)
  };
}
function inflateCompressedFrame(frame, codec) {
  const compressed = readCompressedFrame(frame);
  if (!compressed) {
    return null;
  }
  const { payloadKind, inflatedByteLength, gzipped } = compressed;
  const maxBytes = payloadKind === "text" ? REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES : REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES;
  if (inflatedByteLength > maxBytes) {
    throw new Error(`Compressed frame claims ${inflatedByteLength} bytes`);
  }
  const bytes = codec.gunzip(gzipped, inflatedByteLength + 1);
  if (bytes.byteLength !== inflatedByteLength) {
    throw new Error("Compressed frame inflated to an unexpected length");
  }
  return payloadKind === "binary" ? { kind: "binary", bytes } : { kind: "text", text: codec.decodeUtf8(bytes) };
}

// src/shared/remote-runtime/remote-runtime-client-capabilities.ts
function remoteRuntimeClientCapabilities(additionalCapabilities = []) {
  return Array.from(
    /* @__PURE__ */ new Set([
      AGENT_SESSION_BACKGROUND_TASK_STOP_CAPABILITY,
      AGENT_SESSION_BACKGROUND_TASK_ROW_STOP_CAPABILITY,
      // Reads Gmail and Calendar automation rules without crashing.
      GOOGLE_TRIGGERS_RUNTIME_CAPABILITY,
      AGENT_SESSION_BACKGROUND_TASK_CHILD_VIEWS_CAPABILITY,
      AGENT_SESSION_TURN_ITEM_CAPABILITY,
      SESSION_TAB_CLOSE_INTENT_RUNTIME_CAPABILITY,
      SESSION_TABS_AUTHORITATIVE_INVENTORY_RUNTIME_CAPABILITY,
      AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY,
      SKILL_INSTALL_RESULT_V2_CAPABILITY,
      WORKTREE_GITHUB_PR_SUPPRESSION_RUNTIME_CAPABILITY,
      WORKTREE_VISIBILITY_DEFAULTS_RUNTIME_CAPABILITY,
      WORKTREE_VISIBILITY_SOURCE_DEFAULTS_RUNTIME_CAPABILITY,
      AUTOMATION_OWNER_FENCING_RUNTIME_CAPABILITY,
      REPO_SEARCH_QUALIFIED_REFS_RUNTIME_CAPABILITY,
      REPO_SEARCH_CANONICAL_REFS_RUNTIME_CAPABILITY,
      TERMINAL_QUICK_COMMAND_LONG_PROMPTS_RUNTIME_CAPABILITY,
      TERMINAL_QUICK_COMMAND_LARGE_LISTS_RUNTIME_CAPABILITY,
      // Reads Waiting items; without it the host shows them as In progress.
      BOTS_ITEM_WAITING_CAPABILITY,
      // Switch point: every desktop socket, browser hosting's included, leaves the unread flag to
      // a host that raises it.
      ...ORCA_SIDEBAR_INPUTS_IS_MAIN ? [WORKSPACE_UNREAD_HOST_RAISES_CAPABILITY] : [],
      // Every client sending this list inflates (desktop/CLI: remote-runtime-sealed-frame; mobile: its channel).
      ...compressedFramesDisabled() ? [] : [COMPRESSED_FRAMES_CLIENT_CAPABILITY],
      ...additionalCapabilities
    ])
  );
}

// src/shared/remote-runtime/remote-runtime-client-handshake.ts
function formatRemoteRuntimeCloseMessage(code, reason) {
  const suffixParts = [];
  if (code !== 1005 && code !== 1006) {
    suffixParts.push(String(code));
  }
  const reasonText = reason.toString().trim();
  if (reasonText) {
    suffixParts.push(reasonText);
  }
  return suffixParts.length > 0 ? `Remote Orca runtime closed the connection (${suffixParts.join(": ")}).` : "Remote Orca runtime closed the connection.";
}
function ignoreSettledRemoteRuntimeSocketError() {
}

// src/shared/remote-runtime/pairing/device-key-proof.ts
var import_tweetnacl = __toESM(require("tweetnacl"));
var DOMAIN = "orca-device-proof/v1";
var TRANSCRIPT_HASH_BYTES = 32;
function encodeDeviceProofMessage(purpose, transcriptHash) {
  if (transcriptHash.length !== TRANSCRIPT_HASH_BYTES) {
    throw new Error("device proof needs a 32-byte transcript hash");
  }
  const prefix = new TextEncoder().encode(`${DOMAIN}\0${purpose}\0`);
  const message = new Uint8Array(prefix.length + transcriptHash.length);
  message.set(prefix);
  message.set(transcriptHash, prefix.length);
  return message;
}

// src/shared/remote-runtime/e2ee/mobile-e2ee-v2-contract.ts
var MOBILE_E2EE_V2_PROTOCOL = "orca-mobile-e2ee";
var MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN = "orca-mobile-e2ee/v2/transcript";
var BASE64URL_16_PATTERN2 = /^[A-Za-z0-9_-]{16}$/;
function validateMobileE2EEV2Handshake(helloValue, readyValue) {
  if (!isExactRecord(helloValue, [
    "type",
    "v",
    "clientPublicKeyB64",
    "clientNonceB64",
    "capabilities",
    "context"
  ])) {
    return null;
  }
  if (!isExactRecord(readyValue, [
    "type",
    "v",
    "desktopPublicKeyB64",
    "clientNonceB64",
    "desktopNonceB64",
    "selection",
    "context"
  ])) {
    return null;
  }
  if (helloValue.type !== "e2ee_hello" || helloValue.v !== 2) {
    return null;
  }
  if (readyValue.type !== "e2ee_ready" || readyValue.v !== 2) {
    return null;
  }
  if (!hasExactCapabilities(helloValue.capabilities) || !hasExactSelection(readyValue.selection)) {
    return null;
  }
  const helloContext = parseContext(helloValue.context);
  const readyContext = parseContext(readyValue.context);
  if (!helloContext || !readyContext || !contextsEqual(helloContext, readyContext)) {
    return null;
  }
  if (readyValue.clientNonceB64 !== helloValue.clientNonceB64) {
    return null;
  }
  const clientPublicKey = decodeCanonicalBase64Bytes(helloValue.clientPublicKeyB64, 32);
  const desktopPublicKey = decodeCanonicalBase64Bytes(readyValue.desktopPublicKeyB64, 32);
  const clientNonce = decodeCanonicalBase64Bytes(helloValue.clientNonceB64, 32);
  const desktopNonce = decodeCanonicalBase64Bytes(readyValue.desktopNonceB64, 32);
  if (!clientPublicKey || !desktopPublicKey || !clientNonce || !desktopNonce) {
    return null;
  }
  return {
    hello: helloValue,
    ready: readyValue,
    clientPublicKey,
    desktopPublicKey,
    clientNonce,
    desktopNonce
  };
}
function encodeMobileE2EEV2Transcript(handshake) {
  const { hello, ready } = handshake;
  const fields = [
    ["domain", utf8(MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN)],
    ["mobile-to-desktop.type", utf8(hello.type)],
    ["mobile-to-desktop.version", uint32(hello.v)],
    ["mobile-to-desktop.client-public-key", handshake.clientPublicKey],
    ["mobile-to-desktop.client-nonce", handshake.clientNonce],
    ["mobile-to-desktop.capabilities.framing", encodeNumberList(hello.capabilities.framing)],
    [
      "mobile-to-desktop.capabilities.payload-kinds",
      encodeStringList(hello.capabilities.payloadKinds)
    ],
    ["mobile-to-desktop.context.protocol", utf8(hello.context.protocol)],
    ["mobile-to-desktop.context.initiator", utf8(hello.context.initiator)],
    ["mobile-to-desktop.context.responder", utf8(hello.context.responder)],
    ["mobile-to-desktop.context.transport", utf8(hello.context.transport)],
    ["mobile-to-desktop.context.relay-host-id", utf8(hello.context.relayHostId ?? "")],
    ["desktop-to-mobile.type", utf8(ready.type)],
    ["desktop-to-mobile.version", uint32(ready.v)],
    ["desktop-to-mobile.desktop-public-key", handshake.desktopPublicKey],
    ["desktop-to-mobile.client-nonce-echo", handshake.clientNonce],
    ["desktop-to-mobile.desktop-nonce", handshake.desktopNonce],
    ["desktop-to-mobile.selection.framing", uint32(ready.selection.framing)],
    ["desktop-to-mobile.selection.payload-kinds", encodeStringList(ready.selection.payloadKinds)],
    ["desktop-to-mobile.context.protocol", utf8(ready.context.protocol)],
    ["desktop-to-mobile.context.initiator", utf8(ready.context.initiator)],
    ["desktop-to-mobile.context.responder", utf8(ready.context.responder)],
    ["desktop-to-mobile.context.transport", utf8(ready.context.transport)],
    ["desktop-to-mobile.context.relay-host-id", utf8(ready.context.relayHostId ?? "")]
  ];
  return concatBytes(
    fields.map(
      ([name, value]) => concatBytes([uint32(utf8(name).length), utf8(name), uint32(value.length), value])
    )
  );
}
function parseContext(value) {
  if (!isRecord(value)) {
    return null;
  }
  const transport = value.transport;
  const keys = transport === "relay" ? ["protocol", "initiator", "responder", "transport", "relayHostId"] : ["protocol", "initiator", "responder", "transport"];
  if (!isExactRecord(value, keys)) {
    return null;
  }
  if (value.protocol !== MOBILE_E2EE_V2_PROTOCOL || value.initiator !== "mobile" || value.responder !== "desktop" || transport !== "direct" && transport !== "relay") {
    return null;
  }
  if (transport === "relay" && (typeof value.relayHostId !== "string" || !BASE64URL_16_PATTERN2.test(value.relayHostId))) {
    return null;
  }
  return value;
}
function hasExactCapabilities(value) {
  return isExactRecord(value, ["framing", "payloadKinds"]) && Array.isArray(value.framing) && value.framing.length === 1 && value.framing[0] === 2 && Array.isArray(value.payloadKinds) && value.payloadKinds.length === 2 && value.payloadKinds[0] === "text" && value.payloadKinds[1] === "binary";
}
function hasExactSelection(value) {
  return isExactRecord(value, ["framing", "payloadKinds"]) && value.framing === 2 && Array.isArray(value.payloadKinds) && value.payloadKinds.length === 2 && value.payloadKinds[0] === "text" && value.payloadKinds[1] === "binary";
}
function contextsEqual(left, right) {
  return left.protocol === right.protocol && left.initiator === right.initiator && left.responder === right.responder && left.transport === right.transport && left.relayHostId === right.relayHostId;
}
function decodeCanonicalBase64Bytes(value, length) {
  if (typeof value !== "string" || value.length !== Math.ceil(length / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return null;
  }
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return bytes.length === length && encodeBase64(bytes) === value ? bytes : null;
  } catch {
    return null;
  }
}
function encodeBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
function encodeNumberList(values) {
  return concatBytes([uint32(values.length), ...values.map(uint32)]);
}
function encodeStringList(values) {
  return concatBytes([
    uint32(values.length),
    ...values.map((value) => {
      const bytes = utf8(value);
      return concatBytes([uint32(bytes.length), bytes]);
    })
  ]);
}
function uint32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}
function utf8(value) {
  return new TextEncoder().encode(value);
}
function concatBytes(parts) {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isExactRecord(value, keys) {
  if (!isRecord(value)) {
    return false;
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

// src/shared/remote-runtime/e2ee/mobile-e2ee-v2-framing.ts
var import_tweetnacl2 = __toESM(require("tweetnacl"));
var NONCE_LENGTH = 24;
var SESSION_ID_LENGTH = 32;
var HEADER_LENGTH = SESSION_ID_LENGTH + 1 + 1 + 8;
var FRAME_VERSION = 2;
var MAX_COUNTER = (1n << 64n) - 1n;
function sealMobileE2EEV2Frame(args) {
  validateFrameInputs(args.key, args.sessionId, args.counter);
  const header = encodeHeader(args);
  const nonce = encodeNonce(args);
  const plaintext = concatBytes2([header, args.payload]);
  const ciphertext = (args.sealSecretbox ?? import_tweetnacl2.default.secretbox)(plaintext, nonce, args.key);
  return concatBytes2([nonce, ciphertext]);
}
function openMobileE2EEV2Frame(args) {
  validateFrameInputs(args.key, args.sessionId, args.expectedCounter);
  if (args.frame.length < NONCE_LENGTH + import_tweetnacl2.default.secretbox.overheadLength + HEADER_LENGTH) {
    return null;
  }
  const expected = {
    sessionId: args.sessionId,
    direction: args.direction,
    payloadKind: args.payloadKind,
    counter: args.expectedCounter
  };
  const nonce = encodeNonce(expected);
  if (!equalBytes(args.frame.subarray(0, NONCE_LENGTH), nonce)) {
    return null;
  }
  const openSecretbox = args.openSecretbox ?? import_tweetnacl2.default.secretbox.open;
  const plaintext = openSecretbox(args.frame.subarray(NONCE_LENGTH), nonce, args.key);
  if (!plaintext) {
    return null;
  }
  const header = encodeHeader(expected);
  if (!equalBytes(plaintext.subarray(0, HEADER_LENGTH), header)) {
    return null;
  }
  return plaintext.slice(HEADER_LENGTH);
}
function encodeHeader(args) {
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(args.sessionId, 0);
  header[SESSION_ID_LENGTH] = directionByte(args.direction);
  header[SESSION_ID_LENGTH + 1] = payloadKindByte(args.payloadKind);
  writeUint64(header, SESSION_ID_LENGTH + 2, args.counter);
  return header;
}
function encodeNonce(args) {
  const nonce = new Uint8Array(NONCE_LENGTH);
  nonce.set(args.sessionId.subarray(0, 12), 0);
  nonce[12] = FRAME_VERSION;
  nonce[13] = directionByte(args.direction);
  nonce[14] = payloadKindByte(args.payloadKind);
  nonce[15] = 0;
  writeUint64(nonce, 16, args.counter);
  return nonce;
}
function directionByte(direction) {
  return direction === "mobile-to-desktop" ? 0 : 1;
}
function payloadKindByte(kind) {
  return kind === "text" ? 0 : 1;
}
function validateFrameInputs(key, sessionId, counter) {
  if (key.length !== import_tweetnacl2.default.secretbox.keyLength) {
    throw new Error(`Invalid E2EE v2 key length: ${key.length}`);
  }
  if (sessionId.length !== SESSION_ID_LENGTH) {
    throw new Error(`Invalid E2EE v2 session ID length: ${sessionId.length}`);
  }
  if (counter < 0n || counter > MAX_COUNTER) {
    throw new Error(`Invalid E2EE v2 counter: ${counter}`);
  }
}
function writeUint64(target, offset, value) {
  let remaining = value;
  for (let index = 7; index >= 0; index--) {
    target[offset + index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
}
function concatBytes2(parts) {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
function equalBytes(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

// src/shared/remote-runtime/e2ee/paired-e2ee-v2-client-session.ts
var PairedE2EEV2ClientSession = class _PairedE2EEV2ClientSession {
  constructor(primitives, clientSecretKey, pinnedDesktopPublicKey, hello) {
    this.primitives = primitives;
    this.clientSecretKey = clientSecretKey;
    this.pinnedDesktopPublicKey = pinnedDesktopPublicKey;
    this.hello = hello;
  }
  primitives;
  clientSecretKey;
  pinnedDesktopPublicKey;
  hello;
  inboundCounter = 0n;
  outboundCounter = 0n;
  schedule = null;
  transcriptHashB64Value = null;
  static create(args) {
    const { primitives } = args;
    const keyPair = args.clientKeyPair ?? primitives.generateKeyPair();
    const clientNonce = args.clientNonce ?? primitives.randomBytes(32);
    if (clientNonce.length !== 32) {
      throw new Error(`Invalid client nonce length: ${clientNonce.length}`);
    }
    return new _PairedE2EEV2ClientSession(
      primitives,
      keyPair.secretKey,
      primitives.publicKeyFromBase64(args.desktopPublicKeyB64),
      {
        type: "e2ee_hello",
        v: 2,
        clientPublicKeyB64: primitives.publicKeyToBase64(keyPair.publicKey),
        clientNonceB64: primitives.encodeBase64(clientNonce),
        capabilities: { framing: [2], payloadKinds: ["text", "binary"] },
        context: {
          protocol: "orca-mobile-e2ee",
          initiator: "mobile",
          responder: "desktop",
          transport: args.transport,
          ...args.relayHostId ? { relayHostId: args.relayHostId } : {}
        }
      }
    );
  }
  acceptReady(ready) {
    const handshake = validateMobileE2EEV2Handshake(this.hello, ready);
    if (!handshake || !equalBytes2(handshake.desktopPublicKey, this.pinnedDesktopPublicKey)) {
      return false;
    }
    this.schedule = this.primitives.deriveV2KeySchedule({
      sharedSecret: this.primitives.deriveSharedKey(
        this.clientSecretKey,
        this.pinnedDesktopPublicKey
      ),
      transcript: encodeMobileE2EEV2Transcript(handshake),
      clientNonce: handshake.clientNonce,
      desktopNonce: handshake.desktopNonce
    });
    this.transcriptHashB64Value = this.primitives.encodeBase64(this.schedule.transcriptHash);
    return true;
  }
  get isReady() {
    return this.transcriptHashB64Value !== null;
  }
  get transcriptHashB64() {
    if (!this.transcriptHashB64Value) {
      throw new Error("E2EE v2 ready has not been accepted");
    }
    return this.transcriptHashB64Value;
  }
  openText(frameB64) {
    const frame = this.decodeCanonicalBase64(frameB64);
    if (!frame) {
      return null;
    }
    const plaintext = this.open(frame, "text");
    if (!plaintext) {
      return null;
    }
    return this.primitives.decodeUtf8 ? this.primitives.decodeUtf8(plaintext) : new TextDecoder().decode(plaintext);
  }
  openBinary(frame) {
    return this.open(frame, "binary");
  }
  sealText(plaintext) {
    return this.primitives.encodeBase64(this.seal(new TextEncoder().encode(plaintext), "text"));
  }
  sealBinary(plaintext) {
    return this.seal(plaintext, "binary");
  }
  open(frame, payloadKind) {
    if (!this.schedule) {
      return null;
    }
    const plaintext = openMobileE2EEV2Frame({
      frame,
      key: this.schedule.desktopToMobileKey,
      sessionId: this.schedule.sessionId,
      direction: "desktop-to-mobile",
      payloadKind,
      expectedCounter: this.inboundCounter,
      openSecretbox: this.primitives.openSecretbox
    });
    if (plaintext) {
      this.inboundCounter++;
    }
    return plaintext;
  }
  seal(plaintext, payloadKind) {
    if (!this.schedule) {
      throw new Error("E2EE v2 ready has not been accepted");
    }
    const frame = sealMobileE2EEV2Frame({
      payload: plaintext,
      key: this.schedule.mobileToDesktopKey,
      sessionId: this.schedule.sessionId,
      direction: "mobile-to-desktop",
      payloadKind,
      counter: this.outboundCounter,
      sealSecretbox: this.primitives.sealSecretbox
    });
    this.outboundCounter++;
    return frame;
  }
  decodeCanonicalBase64(value) {
    if (this.primitives.decodeCanonicalBase64) {
      return this.primitives.decodeCanonicalBase64(value);
    }
    try {
      const bytes = this.primitives.decodeBase64(value);
      return this.primitives.encodeBase64(bytes) === value ? bytes : null;
    } catch {
      return null;
    }
  }
};
function equalBytes2(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

// src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts
var PairedE2EEDowngradeError = class extends Error {
  constructor(stage) {
    super(`host is latched to E2EE v2; refusing legacy ${stage}`);
  }
};
function createPairedE2EEClientHandshake(args) {
  return args.framing === "v2" ? createV2Handshake(args) : createLegacyHandshake(args);
}
function createLegacyHandshake(args) {
  const { primitives } = args;
  const parseJson = args.parseJson ?? JSON.parse;
  const serializeJson = args.serializeJson ?? JSON.stringify;
  const mayUseLegacy = () => args.legacyGate?.mayUseLegacy() ?? true;
  const keyPair = args.clientKeyPair ?? primitives.generateKeyPair();
  const channel = createPairedE2EELegacyChannel(
    primitives,
    primitives.deriveSharedKey(
      keyPair.secretKey,
      primitives.publicKeyFromBase64(args.hostPublicKeyB64)
    )
  );
  return {
    framing: "legacy",
    channel,
    helloText: () => {
      if (!mayUseLegacy()) {
        throw new PairedE2EEDowngradeError("hello");
      }
      return JSON.stringify({
        type: "e2ee_hello",
        publicKeyB64: primitives.publicKeyToBase64(keyPair.publicKey)
      });
    },
    acceptReadyText: (frame) => {
      const ready = parseJsonOrUndefined(frame, parseJson);
      if (ready === void 0) {
        return "invalid";
      }
      if (readStringField(ready, "type") !== "e2ee_ready") {
        return "unexpected";
      }
      return mayUseLegacy() ? "accepted" : "downgrade_refused";
    },
    transcriptHashB64: () => null,
    sealAuth: async (credential, options) => {
      if (credential.kind !== "token") {
        throw new Error("device-key credentials need E2EE v2");
      }
      if (!mayUseLegacy()) {
        throw new PairedE2EEDowngradeError("auth");
      }
      return channel.sealText(
        serializeJson({
          type: "e2ee_auth",
          deviceToken: credential.deviceToken,
          ...options?.clientCapabilities ? { clientCapabilities: options.clientCapabilities } : {}
        })
      );
    },
    classifyAuthReply: (plaintext) => {
      const reply = parseJsonOrUndefined(plaintext, parseJson);
      if (reply === void 0) {
        return { kind: "invalid" };
      }
      const type = readStringField(reply, "type");
      return type === "e2ee_authenticated" ? { kind: "authenticated" } : rejectedReply(reply);
    }
  };
}
function createPairedE2EELegacyChannel(primitives, sharedKey) {
  return {
    sealText: (plaintext) => primitives.sealLegacyText(plaintext, sharedKey),
    openText: (frame) => primitives.openLegacyText(frame, sharedKey),
    sealBinary: (plaintext) => primitives.sealLegacyBinary(plaintext, sharedKey),
    openBinary: (frame) => primitives.openLegacyBinary(frame, sharedKey)
  };
}
function createV2Handshake(args) {
  const parseJson = args.parseJson ?? JSON.parse;
  const serializeJson = args.serializeJson ?? JSON.stringify;
  if (!args.transport) {
    throw new Error("E2EE v2 handshake requires a transport context");
  }
  const session = PairedE2EEV2ClientSession.create({
    primitives: args.primitives,
    desktopPublicKeyB64: args.hostPublicKeyB64,
    transport: args.transport,
    relayHostId: args.relayHostId,
    clientKeyPair: args.clientKeyPair,
    clientNonce: args.clientNonce
  });
  return {
    framing: "v2",
    channel: session,
    helloText: () => JSON.stringify(session.hello),
    acceptReadyText: (frame) => {
      const ready = parseJsonOrUndefined(frame, parseJson);
      if (ready === void 0) {
        return "invalid";
      }
      return session.acceptReady(ready) ? "accepted" : "unexpected";
    },
    transcriptHashB64: () => session.isReady ? session.transcriptHashB64 : null,
    sealAuth: async (credential, options) => {
      const transcriptHashB64 = session.transcriptHashB64;
      if (credential.kind === "token") {
        const capabilities = args.v2TokenCapabilities ? options?.clientCapabilities : void 0;
        return session.sealText(
          serializeJson({
            ...pairedE2EEV2TokenAuth(transcriptHashB64, credential.deviceToken),
            ...capabilities ? { clientCapabilities: capabilities } : {}
          })
        );
      }
      const signature = await credential.sign(
        encodeDeviceProofMessage("auth", args.primitives.decodeBase64(transcriptHashB64))
      );
      return session.sealText(
        serializeJson({
          type: "e2ee_auth",
          v: 2,
          transcriptHashB64,
          deviceId: credential.deviceId,
          deviceProofB64: args.primitives.encodeBase64(signature),
          ...options?.clientCapabilities ? { clientCapabilities: options.clientCapabilities } : {}
        })
      );
    },
    classifyAuthReply: (plaintext) => {
      const reply = parseJsonOrUndefined(plaintext, parseJson);
      return reply === void 0 ? { kind: "invalid" } : classifyPairedE2EEV2AuthReply(reply, session.transcriptHashB64);
    }
  };
}
function pairedE2EEV2TokenAuth(transcriptHashB64, deviceToken) {
  return { type: "e2ee_auth", v: 2, transcriptHashB64, deviceToken };
}
function classifyPairedE2EEV2AuthReply(reply, transcriptHashB64) {
  const authenticated = isRecord2(reply) && Object.keys(reply).sort().join(",") === "transcriptHashB64,type,v" && reply.type === "e2ee_authenticated" && reply.v === 2 && reply.transcriptHashB64 === transcriptHashB64;
  return authenticated ? { kind: "authenticated" } : rejectedReply(reply);
}
function parseJsonOrUndefined(text, parseJson) {
  try {
    return parseJson(text);
  } catch {
    return void 0;
  }
}
function isRecord2(value) {
  return typeof value === "object" && value !== null;
}
function readStringField(value, field) {
  if (!isRecord2(value)) {
    return null;
  }
  const fieldValue = value[field];
  return typeof fieldValue === "string" ? fieldValue : null;
}
function rejectedReply(reply) {
  const errorDeviceId = isRecord2(reply) ? readStringField(reply.error, "deviceId") : null;
  return {
    kind: "rejected",
    type: readStringField(reply, "type"),
    errorCode: readErrorCode(reply),
    ...errorDeviceId ? { errorDeviceId } : {}
  };
}
function readErrorCode(value) {
  return isRecord2(value) ? readStringField(value.error, "code") : null;
}

// src/shared/remote-runtime/e2ee/paired-e2ee-framing-policy.ts
function createPairedE2EEFramingPolicy(hostPublicKeyB64, store) {
  void store.hydrate();
  let helloRefused = false;
  const mayUseLegacy = () => store.isLatched(hostPublicKeyB64) === false;
  return {
    // Legacy fallback is allowed only for never-v2 hosts refusing direct v2; otherwise it is a downgrade.
    framingForNextDial: () => helloRefused && mayUseLegacy() ? "legacy" : "v2",
    mayUseLegacy,
    helloRefusalIsAuthFailure: () => store.isLatched(hostPublicKeyB64) === true,
    noteV2Authenticated: () => {
      helloRefused = false;
      store.latch(hostPublicKeyB64);
    },
    noteV2HelloRefused: () => {
      helloRefused = true;
      void store.hydrate();
    }
  };
}

// src/shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives.ts
var import_tweetnacl4 = __toESM(require("tweetnacl"));

// src/shared/remote-runtime/e2ee/node/e2ee-crypto.ts
var import_tweetnacl3 = __toESM(require("tweetnacl"));
var MAX_E2EE_TEXT_PLAINTEXT_BYTES = 4 * 1024 * 1024;
var LEGACY_E2EE_FRAME_OVERHEAD_BYTES = import_tweetnacl3.default.box.nonceLength + import_tweetnacl3.default.box.overheadLength;
var MAX_E2EE_ENCRYPTED_BASE64_CHARACTERS = Math.ceil((MAX_E2EE_TEXT_PLAINTEXT_BYTES + LEGACY_E2EE_FRAME_OVERHEAD_BYTES) / 3) * 4;
function generateKeyPair() {
  return import_tweetnacl3.default.box.keyPair();
}
function deriveSharedKey(ourSecretKey, peerPublicKey) {
  return import_tweetnacl3.default.box.before(peerPublicKey, ourSecretKey);
}
function publicKeyFromBase64(b64) {
  if (b64.length > 44) {
    throw new Error("Invalid public key: encoded value is too large");
  }
  const key = Uint8Array.from(Buffer.from(b64, "base64"));
  if (key.length !== 32) {
    throw new Error(`Invalid public key: expected 32 bytes, got ${key.length}`);
  }
  return key;
}
function publicKeyToBase64(key) {
  return Buffer.from(key).toString("base64");
}
function encrypt(plaintext, sharedKey) {
  const messageBytes = new TextEncoder().encode(plaintext);
  return Buffer.from(encryptBytes(messageBytes, sharedKey)).toString("base64");
}
function decrypt(encrypted, sharedKey) {
  if (encrypted.length > MAX_E2EE_ENCRYPTED_BASE64_CHARACTERS) {
    return null;
  }
  const bundle = Uint8Array.from(Buffer.from(encrypted, "base64"));
  const plaintext = decryptBytes(bundle, sharedKey);
  return plaintext ? new TextDecoder().decode(plaintext) : null;
}
function encryptBytes(plaintext, sharedKey) {
  const nonce = import_tweetnacl3.default.randomBytes(import_tweetnacl3.default.box.nonceLength);
  const ciphertext = import_tweetnacl3.default.box.after(plaintext, nonce, sharedKey);
  const bundle = new Uint8Array(nonce.length + ciphertext.length);
  bundle.set(nonce);
  bundle.set(ciphertext, nonce.length);
  return bundle;
}
function decryptBytes(bundle, sharedKey) {
  if (bundle.length < import_tweetnacl3.default.box.nonceLength + import_tweetnacl3.default.box.overheadLength) {
    return null;
  }
  const nonce = bundle.slice(0, import_tweetnacl3.default.box.nonceLength);
  const ciphertext = bundle.slice(import_tweetnacl3.default.box.nonceLength);
  const plaintext = import_tweetnacl3.default.box.open.after(ciphertext, nonce, sharedKey);
  if (!plaintext) {
    return null;
  }
  return plaintext;
}

// src/shared/remote-runtime/e2ee/node/mobile-e2ee-v2-node-key-schedule.ts
var import_node_crypto = require("node:crypto");
var SALT_LABEL = new TextEncoder().encode("orca-mobile-e2ee/v2/salt\0");
var INFO_LABEL = new TextEncoder().encode("orca-mobile-e2ee/v2/session\0");
function deriveMobileE2EEV2KeySchedule(args) {
  requireLength(args.sharedSecret, 32, "shared secret");
  requireLength(args.clientNonce, 32, "client nonce");
  requireLength(args.desktopNonce, 32, "desktop nonce");
  const transcriptHash = sha256(args.transcript);
  const salt = sha256(concatBytes3([SALT_LABEL, args.clientNonce, args.desktopNonce]));
  const info = concatBytes3([INFO_LABEL, transcriptHash]);
  const expanded = new Uint8Array((0, import_node_crypto.hkdfSync)("sha256", args.sharedSecret, salt, info, 96));
  return {
    mobileToDesktopKey: expanded.slice(0, 32),
    desktopToMobileKey: expanded.slice(32, 64),
    sessionId: expanded.slice(64, 96),
    transcriptHash
  };
}
function sha256(bytes) {
  return new Uint8Array((0, import_node_crypto.createHash)("sha256").update(bytes).digest());
}
function concatBytes3(parts) {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
function requireLength(bytes, expected, label) {
  if (bytes.length !== expected) {
    throw new Error(`Invalid ${label}: expected ${expected} bytes, got ${bytes.length}`);
  }
}

// src/shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives.ts
var NODE_PAIRED_E2EE_PRIMITIVES = {
  generateKeyPair,
  deriveSharedKey,
  randomBytes: (length) => import_tweetnacl4.default.randomBytes(length),
  encodeBase64: (bytes) => Buffer.from(bytes).toString("base64"),
  decodeBase64: (value) => Uint8Array.from(Buffer.from(value, "base64")),
  publicKeyFromBase64,
  publicKeyToBase64,
  sealLegacyText: encrypt,
  openLegacyText: decrypt,
  sealLegacyBinary: encryptBytes,
  openLegacyBinary: decryptBytes,
  deriveV2KeySchedule: deriveMobileE2EEV2KeySchedule
};

// src/shared/remote-runtime/e2ee/node/remote-runtime-e2ee-v2-host-latch.ts
var import_node_fs6 = require("node:fs");

// src/shared/file-content/node-bounded-file-reader.ts
var import_node_fs = require("node:fs");
var MIN_GROWTH_BYTES = 64 * 1024;
var NodeFileReadTooLargeError = class extends Error {
  constructor(observedBytes, maxBytes) {
    super(
      `File too large: ${(observedBytes / 1024 / 1024).toFixed(1)}MB exceeds ${maxBytes / 1024 / 1024}MB limit`
    );
    this.observedBytes = observedBytes;
    this.maxBytes = maxBytes;
    this.name = "NodeFileReadTooLargeError";
  }
  observedBytes;
  maxBytes;
};
var NodeFileNotRegularError = class extends Error {
  constructor() {
    super("Expected a regular file");
    this.name = "NodeFileNotRegularError";
  }
};
function validateSize(size, maxBytes) {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new Error("File has an invalid byte size");
  }
  if (size > maxBytes) {
    throw new NodeFileReadTooLargeError(size, maxBytes);
  }
}
function readNodeFileSyncWithinLimit(filePath, maxBytes, options = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("File read limit must be a non-negative safe integer");
  }
  if (options.regularFileOnly && !(0, import_node_fs.statSync)(filePath).isFile()) {
    throw new NodeFileNotRegularError();
  }
  const flags = options.regularFileOnly ? import_node_fs.constants.O_RDONLY | (process.platform === "win32" ? 0 : import_node_fs.constants.O_NONBLOCK) : "r";
  const descriptor = (0, import_node_fs.openSync)(filePath, flags);
  try {
    const stats = (0, import_node_fs.fstatSync)(descriptor);
    if (options.regularFileOnly && !stats.isFile()) {
      throw new NodeFileNotRegularError();
    }
    validateSize(stats.size, maxBytes);
    let buffer = Buffer.allocUnsafe(stats.size || Math.min(MIN_GROWTH_BYTES, maxBytes));
    let offset = 0;
    while (true) {
      while (offset < buffer.length) {
        const bytesRead2 = (0, import_node_fs.readSync)(descriptor, buffer, offset, buffer.length - offset, offset);
        if (bytesRead2 === 0) {
          return { buffer: buffer.subarray(0, offset), stats };
        }
        offset += bytesRead2;
      }
      const probe = Buffer.allocUnsafe(1);
      const bytesRead = (0, import_node_fs.readSync)(descriptor, probe, 0, 1, offset);
      if (bytesRead === 0) {
        return { buffer: buffer.subarray(0, offset), stats };
      }
      if (offset >= maxBytes) {
        throw new NodeFileReadTooLargeError(offset + bytesRead, maxBytes);
      }
      const nextCapacity = Math.min(
        maxBytes,
        Math.max(MIN_GROWTH_BYTES, buffer.length * 2, offset + bytesRead)
      );
      const expanded = Buffer.allocUnsafe(nextCapacity);
      buffer.copy(expanded, 0, 0, offset);
      expanded[offset] = probe[0];
      buffer = expanded;
      offset += bytesRead;
    }
  } finally {
    (0, import_node_fs.closeSync)(descriptor);
  }
}

// src/shared/secure-storage/secure-file.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs5 = require("node:fs");
var import_node_path2 = require("node:path");

// src/shared/secure-storage/secure-path-hardening-cache.ts
var SECURE_PATH_HARDENING_CACHE_MAX_ENTRIES = 1024;
var SECURE_PATH_HARDENING_CACHE_KEY_MAX_BYTES = 64 * 1024;
var SECURE_PATH_HARDENING_CACHE_KEYS_MAX_BYTES = 512 * 1024;
var DEFAULT_HARDENING_CACHE_BOUNDS = {
  maxEntries: SECURE_PATH_HARDENING_CACHE_MAX_ENTRIES,
  maxKeyBytes: SECURE_PATH_HARDENING_CACHE_KEY_MAX_BYTES,
  maxTotalKeyBytes: SECURE_PATH_HARDENING_CACHE_KEYS_MAX_BYTES
};
var SecurePathHardeningCache = class {
  constructor(bounds) {
    this.bounds = bounds;
  }
  bounds;
  entries = /* @__PURE__ */ new Map();
  retainedKeyBytes = 0;
  get(path) {
    const retained = this.entries.get(path);
    if (!retained) {
      return void 0;
    }
    this.entries.delete(path);
    this.entries.set(path, retained);
    return retained.value;
  }
  set(path, value) {
    const keyBytes = Buffer.byteLength(path, "utf8");
    this.delete(path);
    if (keyBytes > this.bounds.maxKeyBytes || keyBytes > this.bounds.maxTotalKeyBytes || this.bounds.maxEntries <= 0) {
      return false;
    }
    while (this.entries.size >= this.bounds.maxEntries || this.retainedKeyBytes + keyBytes > this.bounds.maxTotalKeyBytes) {
      const oldest = this.entries.keys().next().value;
      if (oldest === void 0) {
        return false;
      }
      this.delete(oldest);
    }
    this.entries.set(path, { value, keyBytes });
    this.retainedKeyBytes += keyBytes;
    return true;
  }
  delete(path) {
    const retained = this.entries.get(path);
    if (!retained) {
      return;
    }
    this.entries.delete(path);
    this.retainedKeyBytes -= retained.keyBytes;
  }
  clear() {
    this.entries.clear();
    this.retainedKeyBytes = 0;
  }
  state() {
    return {
      entries: this.entries.size,
      keyBytes: this.retainedKeyBytes,
      paths: [...this.entries.keys()]
    };
  }
};

// src/shared/secure-storage/secure-path-hardening-report.ts
var consoleReporter = (entry) => {
  if (entry.stage === "recovered") {
    console.info("[secure-path.windows-acl] path hardening recovered", entry);
    return;
  }
  console.warn("[secure-path.windows-acl] failed to restrict path", entry);
};
var reportEntry = consoleReporter;
function reportSecurePathHardening(targetPath, stage, detail) {
  try {
    reportEntry({ targetPath, stage, detail: detail.trim().slice(0, 500) });
  } catch {
  }
}

// src/shared/secure-storage/secure-path-hardening-retry-budget.ts
var HARDENING_RETRY_FLOOR_MS = 6e4;
var HARDENING_RETRY_CEILING_MS = 30 * 6e4;
var monotonicNowMs = () => performance.now();
var HARDENING_THROTTLE_ANNOUNCE_AFTER = 3;
function hardeningRetryDelayMs(attempts) {
  return Math.min(HARDENING_RETRY_FLOOR_MS * 2 ** (attempts - 1), HARDENING_RETRY_CEILING_MS);
}
var hardeningFailures = null;
function failures() {
  hardeningFailures ??= new SecurePathHardeningCache(
    DEFAULT_HARDENING_CACHE_BOUNDS
  );
  return hardeningFailures;
}
function mayAttemptHardening(targetPath) {
  const failure = failures().get(targetPath);
  if (!failure) {
    return true;
  }
  return monotonicNowMs() - failure.at >= hardeningRetryDelayMs(failure.attempts);
}
function recordHardeningOutcome(targetPath, restricted) {
  const previous = failures().get(targetPath);
  if (restricted) {
    failures().delete(targetPath);
    if (previous && previous.attempts >= HARDENING_THROTTLE_ANNOUNCE_AFTER) {
      reportSecurePathHardening(
        targetPath,
        "recovered",
        `hardening succeeded again after ${previous.attempts} consecutive failures`
      );
    }
    return;
  }
  const attempts = (previous?.attempts ?? 0) + 1;
  failures().set(targetPath, { at: monotonicNowMs(), attempts });
  if (attempts === HARDENING_THROTTLE_ANNOUNCE_AFTER) {
    reportSecurePathHardening(
      targetPath,
      "throttled",
      `hardening failed ${attempts} times; backing off toward one retry per ${HARDENING_RETRY_CEILING_MS / 6e4} minutes until it succeeds`
    );
  }
}

// src/shared/secure-storage/secure-path-windows-acl.ts
var import_node_fs3 = require("node:fs");

// src/shared/secure-storage/windows-security-addon.ts
var import_node_fs2 = require("node:fs");
var import_node_module = require("node:module");
var import_node_path = require("node:path");
var import_node_url = require("node:url");

// src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts
var ORCAD_WINDOWS_SECURITY_FILENAME = "windows-security.node";
var ORCAD_SERVER_TARGET_FILENAME = ".server-target";
var ORCAD_NODE_RUNTIME_MARKER_FILENAME = ".runtime-node";
var ORCAD_NODE_PTY_DIR = "node_modules/node-pty";
var ORCAD_CLI_ENTRY_FILENAME = "out/cli/index.js";
var ORCAD_CLI_PACKAGE_FILENAME = "out/package.json";
var ORCAD_NODE_PTY_JS_ARTIFACTS = [
  "package.json",
  "lib/conpty_console_list_agent.js",
  "lib/eventEmitter2.js",
  "lib/index.js",
  "lib/interfaces.js",
  "lib/shared/conout.js",
  "lib/terminal.js",
  "lib/types.js",
  "lib/unixTerminal.js",
  "lib/utils.js",
  "lib/windowsConoutConnection.js",
  "lib/windowsPtyAgent.js",
  "lib/windowsTerminal.js",
  "lib/worker/conoutSocketWorker.js"
].map((file) => `${ORCAD_NODE_PTY_DIR}/${file}`);
var ORCAD_PARCEL_WATCHER_ENTRY = "node_modules/@parcel/watcher/index.js";
var ORCAD_PARCEL_WATCHER_NATIVE = "node_modules/@parcel/watcher/watcher.node";
var ORCAD_EMOJI_SHORTCODE_DATASET = "node_modules/emojibase-data/en/shortcodes/emojibase.json";
var ORCAD_LINEAR_SDK_ENTRY = "node_modules/@linear/sdk/index.js";
var ORCAD_LAUNCHER_FILENAME = "orcad.js";
var ORCAD_SERVER_ENTRY_FILENAME = "orcad-server.js";
var ORCAD_FOREIGN_SQLITE_READER_ENTRY = "foreign-sqlite-reader-entry.js";
var ORCAD_PORT_SCAN_COMMAND_WORKER_ENTRY = "port-scan-command-worker-entry.js";
var ORCAD_SESSION_SCANNER_SERVICE_ENTRY = "session-scanner-service-entry.js";
var ORCAD_SESSION_SEARCH_WORKER_ENTRY = "session-search-worker-entry.js";
var ORCAD_COMPUTER_SIDECAR_ENTRY = "computer-sidecar.js";
var ORCAD_COMPUTER_USE_RUNTIME_ARTIFACTS = [
  "computer-use-linux/runtime.py",
  "computer-use-windows/runtime.ps1"
];
var ORCAD_RIPGREP_LICENSE_ARTIFACTS = [
  "ripgrep/licenses/JEMALLOC-COPYING",
  "ripgrep/licenses/LICENSE-MIT",
  "ripgrep/licenses/LLVM-LIBUNWIND-LICENSE.TXT",
  "ripgrep/licenses/MUSL-COPYRIGHT",
  "ripgrep/licenses/PCRE2-LICENCE.md",
  "ripgrep/licenses/README.md",
  "ripgrep/licenses/RUST-CRATE-NOTICES.txt",
  "ripgrep/licenses/SLJIT-LICENSE",
  "ripgrep/licenses/UNLICENSE"
];
var ORCAD_NATIVE_CHAT_VISUALS_ARTIFACTS = [
  "native-chat-visuals/.claude-plugin/plugin.json",
  "native-chat-visuals/skills/orca-chat-visuals/SKILL.md"
];
var ORCAD_MOBILE_WEB_DIR = "out/mobile-web";
var ORCAD_MOBILE_WEB_MANIFEST = `${ORCAD_MOBILE_WEB_DIR}/manifest.json`;
var ORCAD_ARTIFACTS = [
  { filename: ORCAD_CLI_ENTRY_FILENAME },
  { filename: ORCAD_CLI_PACKAGE_FILENAME },
  { filename: ORCAD_LAUNCHER_FILENAME },
  { filename: ORCAD_SERVER_ENTRY_FILENAME },
  // Forked so a native @parcel/watcher fault kills the child, not the server.
  { filename: "parcel-watcher-process-entry.js" },
  // Forked so PTYs outlive the runtime process; its absence makes every restart destructive.
  { filename: "daemon-entry.js" },
  { filename: "runtime-environment-store-worker-entry.js" },
  { filename: "profile-state-writer-worker-entry.js" },
  { filename: "profile-state-backup-worker-entry.js" },
  { filename: "command-path-directory-worker-entry.js" },
  // Worker thread that reads other apps' SQLite (the OpenCode binder and history) off the event loop.
  { filename: ORCAD_FOREIGN_SQLITE_READER_ENTRY },
  { filename: "journal-sql-worker-entry.js" },
  { filename: "journal-sql-reader-entry.js" },
  // Terminal agent identity SQL runs in this worker thread, off the hook server's loop.
  { filename: "agent-identity-worker-entry.js" },
  // Bot stores' SQL (items) runs in this worker thread, off the event loop.
  { filename: "bots-db-worker-entry.js" },
  // Codex launch trust grants edit configs and the ownership ledger in this worker thread.
  { filename: "codex-project-trust-worker-entry.js" },
  // Orchestration read queries (connector worker activity) run in this worker thread, off the event loop.
  { filename: "orchestration-reader-entry.js" },
  { filename: ORCAD_PORT_SCAN_COMMAND_WORKER_ENTRY },
  // Forked so transcript parsing stays off the server's event loop.
  { filename: ORCAD_SESSION_SCANNER_SERVICE_ENTRY },
  // Session search queries run in a worker thread, also off the event loop.
  { filename: ORCAD_SESSION_SEARCH_WORKER_ENTRY },
  // Account worker threads keep CLI probes and Claude setup off the event loop.
  { filename: "worker-thread-child-process-entry.js" },
  { filename: "claude-profile-setup-worker-entry.js" },
  // Claude fork and rewind copy a transcript in a worker thread, off the event loop.
  { filename: "claude-conversation-fork-worker-entry.js" },
  // Stats & Usage scans this host's agent transcripts in a worker thread, off the event loop.
  { filename: "usage-scan-worker-entry.js" },
  // Dictation loads the recognizer named by orca serve (#31174).
  { filename: "stt-worker.js" },
  // Reads a Drive PDF's text off the event loop for `orca drive read`.
  { filename: "google-pdf-text-worker-entry.js" },
  // The forked computer sidecar finds platform runtimes beside itself (#31777).
  { filename: ORCAD_COMPUTER_SIDECAR_ENTRY },
  ...ORCAD_COMPUTER_USE_RUNTIME_ARTIFACTS.map((filename) => ({ filename })),
  // Target-specific even when the JavaScript bundle is shared across packaged slots.
  { filename: ORCAD_SERVER_TARGET_FILENAME },
  // orcad never depends on a host runtime or host-installed native module.
  { filename: ORCAD_NODE_RUNTIME_MARKER_FILENAME },
  { filename: ORCAD_PARCEL_WATCHER_ENTRY },
  { filename: ORCAD_PARCEL_WATCHER_NATIVE },
  { filename: ORCAD_EMOJI_SHORTCODE_DATASET },
  { filename: ORCAD_LINEAR_SDK_ENTRY },
  ...ORCAD_NODE_PTY_JS_ARTIFACTS.map((filename) => ({ filename })),
  ...ORCAD_RIPGREP_LICENSE_ARTIFACTS.map((filename) => ({ filename })),
  ...ORCAD_NATIVE_CHAT_VISUALS_ARTIFACTS.map((filename) => ({ filename })),
  // Missing page suppresses mobileWeb.bundle.v1, leaving paired phones without a page.
  { filename: ORCAD_MOBILE_WEB_MANIFEST }
];

// src/shared/secure-storage/windows-security-addon.ts
var WINDOWS_FILE_ALL_ACCESS = 2032127;
var nativeLookupDirectory = (0, import_node_path.basename)(__dirname) === "secure-storage" && ((0, import_node_path.basename)(__filename) === "windows-security-addon.ts" || (0, import_node_path.basename)(__filename) === "windows-security-addon.js") ? (0, import_node_path.join)(__dirname, "..") : __dirname;
var requireFromHere = (0, import_node_module.createRequire)(
  nativeLookupDirectory === __dirname ? __filename : new URL(`../${(0, import_node_path.basename)(__filename)}`, (0, import_node_url.pathToFileURL)(__filename))
);
var loaded = null;
function loadWindowsSecurity() {
  loaded ??= loadOnce();
  return loaded;
}
function loadOnce() {
  if (process.platform !== "win32") {
    return { error: `unsupported on ${process.platform}` };
  }
  const failures2 = [];
  const candidates = [
    () => (0, import_node_path.join)(nativeLookupDirectory, ORCAD_WINDOWS_SECURITY_FILENAME),
    () => (0, import_node_path.join)(nativeLookupDirectory, "..", "..", ORCAD_WINDOWS_SECURITY_FILENAME),
    () => trustedPackagePath(requireFromHere.resolve("@orca/windows-security"), appRoots())
  ];
  for (const candidate of candidates) {
    try {
      const modulePath = candidate();
      return { ...prepare(requireFromHere(modulePath)), modulePath };
    } catch (error) {
      failures2.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { error: failures2.join("; ") };
}
function appRoots() {
  const checkout = (0, import_node_path.basename)(nativeLookupDirectory) === "chunks" ? (0, import_node_path.join)(nativeLookupDirectory, "..", "..", "..") : (0, import_node_path.join)(nativeLookupDirectory, "..", "..");
  return "resourcesPath" in process && typeof process.resourcesPath === "string" ? [process.resourcesPath, checkout] : [checkout];
}
function trustedPackagePath(resolved, roots) {
  const real = (0, import_node_fs2.realpathSync)(resolved);
  if (roots.some((root) => isInsidePackageRoot(real, (0, import_node_fs2.realpathSync)(root)))) {
    return real;
  }
  throw new Error(`refusing @orca/windows-security outside the app: ${real}`);
}
function isInsidePackageRoot(real, root) {
  const fromRoot = (0, import_node_path.relative)(root, real);
  return fromRoot !== "" && !fromRoot.startsWith("..") && !(0, import_node_path.isAbsolute)(fromRoot);
}
function prepare(raw) {
  const writes = /* @__PURE__ */ new Map();
  const inPathOrder = (path, write) => {
    const namespaced = (0, import_node_path.toNamespacedPath)(path);
    const key = namespaced.toLowerCase();
    const run = () => write(namespaced);
    const next = (writes.get(key) ?? Promise.resolve()).then(run, run);
    const settled = next.catch(() => void 0);
    writes.set(key, settled);
    void settled.then(() => {
      if (writes.get(key) === settled) {
        writes.delete(key);
      }
    });
    return next;
  };
  return {
    userSid: raw.currentUserSid(),
    addon: {
      getDaclAces: (path) => raw.getDaclAces((0, import_node_path.toNamespacedPath)(path)),
      setDaclSddl: (path, sddl) => raw.setDaclSddl((0, import_node_path.toNamespacedPath)(path), sddl),
      setDaclSddlAsync: (path, sddl) => inPathOrder(path, (namespaced) => raw.setDaclSddlAsync(namespaced, sddl)),
      createFileWithDacl: (path, sddl, data, strict) => raw.createFileWithDacl((0, import_node_path.toNamespacedPath)(path), sddl, data, strict),
      readFileWithDacl: (path, maxBytes) => raw.readFileWithDacl((0, import_node_path.toNamespacedPath)(path), maxBytes),
      readGenericCredential: (target) => raw.readGenericCredential(target),
      writeGenericCredential: (target, user, data) => raw.writeGenericCredential(target, user, data),
      grantAccess: (path, sid, mask, options) => raw.grantAccess((0, import_node_path.toNamespacedPath)(path), sid, mask, options),
      grantAccessAsync: (path, sid, mask, options) => inPathOrder(path, (namespaced) => raw.grantAccessAsync(namespaced, sid, mask, options)),
      clearStdHandleInheritance: () => raw.clearStdHandleInheritance(),
      spawnDetachedIsolated: (file, commandLine, cwd, environmentBlock, onExit) => raw.spawnDetachedIsolated(file, commandLine, cwd, environmentBlock, onExit),
      isolatedSpawnBreaksAwayFromJob: () => raw.isolatedSpawnBreaksAwayFromJob(),
      tcpClientOwnerAsync: (clientHost, clientPort, serverHost, serverPort) => raw.tcpClientOwnerAsync(clientHost, clientPort, serverHost, serverPort),
      hasNativeExport: (name) => raw.hasNativeExport(name)
    }
  };
}

// src/shared/secure-storage/windows-secure-dacl.ts
var LOCAL_SYSTEM_SID = "S-1-5-18";
var BUILTIN_ADMINISTRATORS_SID = "S-1-5-32-544";
var ACCESS_ALLOWED_ACE_TYPE = 0;
var ACCESS_DENIED_ACE_TYPE = 1;
var OBJECT_INHERIT_ACE = 1;
var CONTAINER_INHERIT_ACE = 2;
var INHERIT_ONLY_ACE = 8;
var GENERIC_ALL = 268435456;
function hardenedDaclSddl(userSid, isDirectory) {
  const flags = isDirectory ? "OICI" : "";
  return `D:P(A;${flags};FA;;;${LOCAL_SYSTEM_SID})(A;${flags};FA;;;${BUILTIN_ADMINISTRATORS_SID})(A;${flags};FA;;;${userSid})`;
}
function findSecureDaclViolation(dacl, userSid, isDirectory) {
  const privateViolation = findPrivateDaclViolation(dacl, userSid);
  if (privateViolation || !dacl) {
    return privateViolation;
  }
  if (!dacl.protected) {
    return "DACL is not protected; the parent still propagates into it";
  }
  const inheritsToChildren = OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE;
  const usable = dacl.aces.some(
    (ace) => ace.type === ACCESS_ALLOWED_ACE_TYPE && ace.sid === userSid && (ace.flags & INHERIT_ONLY_ACE) === 0 && ((ace.mask & GENERIC_ALL) !== 0 || (ace.mask & WINDOWS_FILE_ALL_ACCESS) === WINDOWS_FILE_ALL_ACCESS) && (!isDirectory || (ace.flags & inheritsToChildren) === inheritsToChildren)
  );
  return usable ? null : `missing full control for ${userSid}`;
}
function findPrivateDaclViolation(dacl, userSid) {
  if (!dacl) {
    return "the path has a NULL DACL, which grants everyone everything";
  }
  const unsupported = dacl.aces.find(
    (ace) => ace.type !== ACCESS_ALLOWED_ACE_TYPE && ace.type !== ACCESS_DENIED_ACE_TYPE
  );
  if (unsupported) {
    return `unsupported ACE type ${unsupported.type}`;
  }
  const allowed = /* @__PURE__ */ new Set([userSid, LOCAL_SYSTEM_SID, BUILTIN_ADMINISTRATORS_SID]);
  const stranger = dacl.aces.find(
    (ace) => ace.type === ACCESS_ALLOWED_ACE_TYPE && !allowed.has(ace.sid ?? "")
  );
  if (stranger) {
    return `unexpected rule for ${stranger.sid}`;
  }
  return null;
}

// src/shared/secure-storage/secure-path-windows-acl.ts
function restrictWindowsDirectory(dirPath) {
  const security = securityFor(dirPath);
  return security ? restrictAsync(security, dirPath, true) : Promise.resolve(false);
}
async function restrictAsync(security, targetPath, isDirectory) {
  if (violationOf(security, targetPath, isDirectory) === null) {
    return true;
  }
  try {
    await security.addon.setDaclSddlAsync(
      targetPath,
      hardenedDaclSddl(security.userSid, isDirectory)
    );
  } catch (error) {
    reportSecurePathHardening(targetPath, "apply", String(error));
    return false;
  }
  return verifyAfterApply(security, targetPath, isDirectory);
}
function restrictWindowsPathSync(targetPath, isDirectory) {
  const security = securityFor(targetPath);
  if (!security) {
    return false;
  }
  if (violationOf(security, targetPath, isDirectory) === null) {
    return true;
  }
  try {
    security.addon.setDaclSddl(targetPath, hardenedDaclSddl(security.userSid, isDirectory));
  } catch (error) {
    reportSecurePathHardening(targetPath, "apply", String(error));
    return false;
  }
  return verifyAfterApply(security, targetPath, isDirectory);
}
function writeRestrictedWindowsFile(targetPath, contents, strict = false, options = {}) {
  const security = securityFor(targetPath);
  if (!security) {
    if (strict) {
      throw new Error("Private Windows credential-file protection is unavailable.");
    }
    if (!options.ownerOnly) {
      (0, import_node_fs3.writeFileSync)(targetPath, contents, { encoding: "utf-8", mode: 384 });
    }
    return false;
  }
  const data = typeof contents === "string" ? Buffer.from(contents, "utf-8") : contents;
  const sddl = hardenedDaclSddl(security.userSid, false);
  if (!options.ownerOnly) {
    security.addon.createFileWithDacl(targetPath, sddl, data, strict);
    return verifyAfterApply(security, targetPath, false);
  }
  security.addon.createFileWithDacl(targetPath, sddl, Buffer.alloc(0), strict);
  if (!verifyAfterApply(security, targetPath, false)) {
    return false;
  }
  (0, import_node_fs3.writeFileSync)(targetPath, data, { flag: "r+" });
  return true;
}
function verifyAfterApply(security, targetPath, isDirectory) {
  const invalid = violationOf(security, targetPath, isDirectory);
  if (invalid) {
    reportSecurePathHardening(targetPath, "verify", invalid);
    return false;
  }
  return true;
}
function violationOf(security, targetPath, isDirectory) {
  try {
    return findSecureDaclViolation(
      security.addon.getDaclAces(targetPath),
      security.userSid,
      isDirectory
    );
  } catch (error) {
    return String(error);
  }
}
var reportedLoadFailure = false;
function securityFor(targetPath) {
  const loaded2 = loadWindowsSecurity();
  if ("error" in loaded2) {
    if (!reportedLoadFailure) {
      reportedLoadFailure = true;
      reportSecurePathHardening(targetPath, "addon", loaded2.error);
    }
    return null;
  }
  return loaded2;
}

// src/shared/secure-storage/secure-path-metadata-snapshot.ts
var import_node_fs4 = require("node:fs");
function getHardenedPathCacheEntry(targetPath, isDirectory) {
  try {
    const stats = (0, import_node_fs4.statSync)(targetPath);
    if (stats.isDirectory() !== isDirectory) {
      return null;
    }
    return {
      isDirectory,
      dev: stats.dev,
      ino: stats.ino,
      size: stats.size,
      // Special bits included: a setuid/setgid/sticky bit is drift that hardening must clear.
      mode: stats.mode & 4095,
      ctimeMs: stats.ctimeMs,
      mtimeMs: stats.mtimeMs,
      birthtimeMs: stats.birthtimeMs
    };
  } catch {
    return null;
  }
}
function hardenedPathCacheEntriesMatch(a, b) {
  return a.isDirectory === b.isDirectory && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mode === b.mode && a.ctimeMs === b.ctimeMs && a.mtimeMs === b.mtimeMs && a.birthtimeMs === b.birthtimeMs;
}

// src/shared/secure-storage/secure-file.ts
var UNSUPPORTED_DIRECTORY_FSYNC_CODES = /* @__PURE__ */ new Set(["EINVAL", "ENOTSUP", "EOPNOTSUPP"]);
var hardenedPathsThisProcess = new SecurePathHardeningCache(
  DEFAULT_HARDENING_CACHE_BOUNDS
);
var hardenedDirectoryPathsThisProcess = new SecurePathHardeningCache(
  DEFAULT_HARDENING_CACHE_BOUNDS
);
function hardenWindowsDirectoryOnce(dirPath) {
  if (hardenedDirectoryPathsThisProcess.get(dirPath) || !mayAttemptHardening(dirPath)) {
    return;
  }
  hardenedDirectoryPathsThisProcess.set(dirPath, true);
  void restrictWindowsDirectory(dirPath).then((restricted) => {
    recordHardeningOutcome(dirPath, restricted);
    if (!restricted) {
      hardenedDirectoryPathsThisProcess.delete(dirPath);
    }
  });
}
function hardenSecurePathOnce(targetPath, isDirectory) {
  if (isDirectory && process.platform === "win32") {
    hardenWindowsDirectoryOnce(targetPath);
    return true;
  }
  const currentEntry = getHardenedPathCacheEntry(targetPath, isDirectory);
  if (!currentEntry) {
    hardenedPathsThisProcess.delete(targetPath);
  }
  const cachedEntry = hardenedPathsThisProcess.get(targetPath);
  if (currentEntry && cachedEntry && hardenedPathCacheEntriesMatch(currentEntry, cachedEntry)) {
    return true;
  }
  if (process.platform === "win32") {
    return hardenExistingWindowsFile(targetPath);
  }
  const mode = isDirectory ? 448 : 384;
  if (currentEntry?.mode === mode) {
    hardenedPathsThisProcess.set(targetPath, currentEntry);
    return true;
  }
  (0, import_node_fs5.chmodSync)(targetPath, mode);
  rememberHardenedPath(targetPath, isDirectory);
  return true;
}
function hardenExistingWindowsFile(targetPath) {
  if (!mayAttemptHardening(targetPath)) {
    return false;
  }
  const restricted = restrictWindowsPathSync(targetPath, false);
  recordHardeningOutcome(targetPath, restricted);
  if (restricted) {
    rememberHardenedPath(targetPath, false);
  }
  return restricted;
}
function writeSecureJsonFile(targetPath, value, options = {}) {
  return writeSecureFile(targetPath, JSON.stringify(value, null, 2), options);
}
function writeSecureFile(targetPath, contents, options = {}) {
  const dir = (0, import_node_path2.dirname)(targetPath);
  if (!(0, import_node_fs5.existsSync)(dir)) {
    (0, import_node_fs5.mkdirSync)(dir, { recursive: true, mode: 448 });
  }
  hardenSecurePathOnce(dir, true);
  const tmpFile = `${targetPath}.${process.pid}.${Date.now()}.${(0, import_node_crypto2.randomBytes)(4).toString("hex")}.tmp`;
  try {
    const restricted = process.platform === "win32" ? writeRestrictedWindowsFile(tmpFile, contents, false, { ownerOnly: options.ownerOnly }) : writeModeRestrictedFile(tmpFile, contents);
    if (options.ownerOnly && !restricted) {
      (0, import_node_fs5.rmSync)(tmpFile, { force: true });
      return false;
    }
    if (options.durable) {
      fsyncFileSync(tmpFile);
    }
    if (options.shouldPublish && !options.shouldPublish()) {
      (0, import_node_fs5.rmSync)(tmpFile, { force: true });
      return false;
    }
    (0, import_node_fs5.renameSync)(tmpFile, targetPath);
    options.onPublished?.();
    if (restricted) {
      rememberHardenedPath(targetPath, false);
      recordHardeningOutcome(targetPath, true);
    }
    if (options.durable) {
      bestEffortFsyncDirectorySync(dir);
    }
    return restricted;
  } catch (error) {
    (0, import_node_fs5.rmSync)(tmpFile, { force: true });
    throw error;
  }
}
function writeModeRestrictedFile(tmpFile, contents) {
  (0, import_node_fs5.writeFileSync)(tmpFile, contents, { encoding: "utf-8", mode: 384 });
  (0, import_node_fs5.chmodSync)(tmpFile, 384);
  return true;
}
function fsyncPathSync(path, flags) {
  const descriptor = (0, import_node_fs5.openSync)(path, flags);
  try {
    (0, import_node_fs5.fsyncSync)(descriptor);
  } finally {
    (0, import_node_fs5.closeSync)(descriptor);
  }
}
function fsyncFileSync(path) {
  fsyncPathSync(path, process.platform === "win32" ? "r+" : "r");
}
function bestEffortFsyncDirectorySync(directory) {
  if (process.platform === "win32") {
    return;
  }
  try {
    fsyncPathSync(directory, "r");
  } catch (error) {
    if (error instanceof Error && UNSUPPORTED_DIRECTORY_FSYNC_CODES.has(error.code ?? "")) {
      return;
    }
    throw error;
  }
}
function rememberHardenedPath(targetPath, isDirectory) {
  const entry = getHardenedPathCacheEntry(targetPath, isDirectory);
  if (entry) {
    hardenedPathsThisProcess.set(targetPath, entry);
  } else {
    hardenedPathsThisProcess.delete(targetPath);
  }
}

// src/shared/remote-runtime/e2ee/node/remote-runtime-e2ee-v2-host-latch.ts
var MAX_LATCHED_HOSTS = 512;
var MAX_FILE_BYTES = 64 * 1024;
var MAX_HOST_KEY_LENGTH = 128;
var configured = null;
function remoteRuntimeE2EEV2HostLatchStore() {
  configured ??= { userDataPath: null, store: createNodeE2EEV2HostLatchStore(null) };
  return configured.store;
}
function createNodeE2EEV2HostLatchStore(filePath) {
  let latched = null;
  const load = () => {
    const current = latched ?? /* @__PURE__ */ new Set();
    for (const key of readLatchedHosts(filePath)) {
      current.add(key);
    }
    latched = current;
    return current;
  };
  return {
    // Why re-read: the other process (desktop or CLI) may have latched the host since.
    hydrate: async () => {
      load();
    },
    // Why never null: the file read is synchronous, so the answer is always known.
    isLatched: (hostPublicKeyB64) => (latched ?? load()).has(hostPublicKeyB64),
    latch: (hostPublicKeyB64) => {
      const current = latched ?? load();
      if (!hostPublicKeyB64 || current.has(hostPublicKeyB64)) {
        return;
      }
      current.add(hostPublicKeyB64);
      persist(filePath, load());
    },
    unlatch: (hostPublicKeyB64) => {
      const current = load();
      if (current.delete(hostPublicKeyB64)) {
        persist(filePath, current);
      }
    }
  };
}
function persist(filePath, hosts) {
  if (!filePath) {
    return;
  }
  try {
    writeSecureJsonFile(filePath, { version: 1, hosts: [...hosts].slice(-MAX_LATCHED_HOSTS) });
  } catch (error) {
    console.warn("[remote-runtime] Could not save the E2EE v2 host list:", error);
  }
}
function readLatchedHosts(filePath) {
  if (!filePath || !(0, import_node_fs6.existsSync)(filePath)) {
    return [];
  }
  try {
    const parsed = JSON.parse(
      readNodeFileSyncWithinLimit(filePath, MAX_FILE_BYTES).buffer.toString("utf8")
    );
    const hosts = typeof parsed === "object" && parsed !== null && "hosts" in parsed ? parsed.hosts : null;
    return Array.isArray(hosts) ? hosts.filter(
      (key) => typeof key === "string" && key.length > 0 && key.length <= MAX_HOST_KEY_LENGTH
    ) : [];
  } catch {
    return [];
  }
}

// src/shared/remote-runtime/rpc/runtime-rpc-envelope.ts
var import_zod2 = require("zod");
var MetaSuccess = lazyZodSchema(
  () => import_zod2.z.object({
    runtimeId: import_zod2.z.string()
  }).strip()
);
var MetaFailure = lazyZodSchema(
  () => import_zod2.z.object({
    runtimeId: import_zod2.z.union([import_zod2.z.string(), import_zod2.z.null()])
  }).strip().optional()
);
var Success = lazyZodSchema(
  () => import_zod2.z.object({
    id: import_zod2.z.string(),
    ok: import_zod2.z.literal(true),
    result: import_zod2.z.unknown(),
    _meta: MetaSuccess
  }).strip()
);
var Failure = lazyZodSchema(
  () => import_zod2.z.object({
    id: import_zod2.z.string(),
    ok: import_zod2.z.literal(false),
    error: import_zod2.z.object({
      code: import_zod2.z.string(),
      message: import_zod2.z.string(),
      data: import_zod2.z.unknown().optional()
    }).strip(),
    _meta: MetaFailure
  }).strip()
);
var Keepalive = lazyZodSchema(
  () => import_zod2.z.object({
    _keepalive: import_zod2.z.literal(true)
  }).strip()
);
var RuntimeRpcEnvelopeSchema = lazyZodSchema(() => import_zod2.z.union([Success, Failure, Keepalive]));
var ExpectedRuntimeSourceSchema = lazyZodSchema(
  () => import_zod2.z.object({
    sourceId: import_zod2.z.string().min(1).max(4096),
    runtimeId: import_zod2.z.string().min(1).max(4096)
  })
);
function isKeepaliveFrame(frame) {
  return typeof frame === "object" && frame !== null && "_keepalive" in frame && frame._keepalive === true;
}

// src/shared/json-stream/json-text-structure-limit.ts
var JsonTextStructureCapacityError = class extends Error {
  constructor(resource, limit) {
    super(
      resource === "structuralTokens" ? `JSON structure exceeds ${limit} tokens` : `JSON nesting exceeds ${limit} levels`
    );
    this.resource = resource;
    this.limit = limit;
    this.name = "JsonTextStructureCapacityError";
  }
  resource;
  limit;
};
function assertJsonTextStructureWithinLimits(content, limits) {
  new JsonTextStructureValidator(limits).consume(content);
}
var JsonTextStructureValidator = class {
  constructor(limits) {
    this.limits = limits;
    assertLimit(limits.structuralTokens);
    assertLimit(limits.nestingDepth);
  }
  limits;
  structuralTokens = 0;
  depth = 0;
  maximumDepth = 0;
  inString = false;
  escaped = false;
  consume(content) {
    let linearString = false;
    for (let index = 0; index < content.length; index += 1) {
      const character = content[index];
      if (this.inString) {
        if (this.escaped) {
          this.escaped = false;
          continue;
        }
        if (!linearString) {
          const quote = content.indexOf('"', index);
          const end = quote === -1 ? content.length : quote;
          let backslashes = 0;
          for (let at = end - 1; at >= index && content[at] === "\\"; at -= 1) {
            backslashes++;
          }
          if (quote === -1) {
            this.escaped = backslashes % 2 !== 0;
            return;
          }
          index = quote;
          if (backslashes % 2 === 0) {
            this.inString = false;
          } else {
            linearString = true;
          }
          continue;
        }
        if (character === "\\") {
          this.escaped = true;
        } else if (character === '"') {
          this.inString = false;
          linearString = false;
        }
        continue;
      }
      if (character === '"') {
        this.inString = true;
        continue;
      }
      if (!isStructuralToken(character)) {
        continue;
      }
      this.structuralTokens++;
      if (this.structuralTokens > this.limits.structuralTokens) {
        throw new JsonTextStructureCapacityError("structuralTokens", this.limits.structuralTokens);
      }
      if (character === "{" || character === "[") {
        this.depth++;
        this.maximumDepth = Math.max(this.maximumDepth, this.depth);
        if (this.depth > this.limits.nestingDepth) {
          throw new JsonTextStructureCapacityError("nestingDepth", this.limits.nestingDepth);
        }
      } else if (character === "}" || character === "]") {
        this.depth = Math.max(0, this.depth - 1);
      }
    }
  }
  usage() {
    return { structuralTokens: this.structuralTokens, nestingDepth: this.maximumDepth };
  }
};
function assertLimit(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError("JSON structure limits must be non-negative safe integers");
  }
}
function isStructuralToken(character) {
  return character === "{" || character === "}" || character === "[" || character === "]" || character === "," || character === ":";
}

// src/shared/remote-runtime/requests/remote-runtime-request-frames.ts
var REMOTE_RUNTIME_JSON_STRUCTURE_LIMITS = {
  structuralTokens: 256 * 1024,
  nestingDepth: 64
};
function parseRemoteRuntimeJsonText(content) {
  assertJsonTextStructureWithinLimits(content, REMOTE_RUNTIME_JSON_STRUCTURE_LIMITS);
  return JSON.parse(content);
}

// src/shared/remote-runtime/remote-runtime-client-framing.ts
var V2_REFUSAL_MEMORY_MS = 30 * 6e4;
var UNSUPPORTED_HELLO_CLOSE_CODE = 4001;
var policies = /* @__PURE__ */ new Map();
function framingPolicyFor(hostPublicKeyB64, store) {
  const now = Date.now();
  const existing = policies.get(hostPublicKeyB64);
  if (existing?.store === store && now - existing.createdAt < V2_REFUSAL_MEMORY_MS) {
    return existing.policy;
  }
  const policy = createPairedE2EEFramingPolicy(hostPublicKeyB64, store);
  policies.set(hostPublicKeyB64, { policy, store, createdAt: now });
  return policy;
}
function createRemoteRuntimeClientHandshake(hostPublicKeyB64, options = {}) {
  const store = remoteRuntimeE2EEV2HostLatchStore();
  const policy = framingPolicyFor(hostPublicKeyB64, store);
  const latched = store.isLatched(hostPublicKeyB64) === true;
  const framing = options.latchedHostCheck ? "legacy" : latched ? "v2" : options.probeV2 ? policy.framingForNextDial() : "legacy";
  const handshake = createPairedE2EEClientHandshake({
    primitives: NODE_PAIRED_E2EE_PRIMITIVES,
    hostPublicKeyB64,
    framing,
    transport: "direct",
    ...options.latchedHostCheck ? {} : { legacyGate: policy },
    v2TokenCapabilities: true,
    parseJson: parseRemoteRuntimeJsonText,
    serializeJson: serializeRemoteRuntimePayload
  });
  let readyAccepted = false;
  let authShapeRefused = false;
  return {
    ...handshake,
    acceptReadyText: (frame) => {
      const verdict = handshake.acceptReadyText(frame);
      readyAccepted ||= verdict === "accepted";
      return verdict;
    },
    classifyAuthReply: (plaintext) => {
      const reply = handshake.classifyAuthReply(plaintext);
      if (handshake.framing === "v2" && reply.kind === "authenticated") {
        policy.noteV2Authenticated();
      }
      authShapeRefused ||= reply.kind === "rejected" && reply.errorCode === "bad_auth";
      return reply;
    },
    v2Refusal: (error) => {
      const helloRefused = !readyAccepted && error instanceof RemoteRuntimeClientError && error.closeCode === UNSUPPORTED_HELLO_CLOSE_CODE;
      if (handshake.framing !== "v2" || !helloRefused && !authShapeRefused) {
        return null;
      }
      if (policy.helloRefusalIsAuthFailure()) {
        return "latched-host";
      }
      policy.noteV2HelloRefused();
      return policy.framingForNextDial() === "legacy" ? "older-host" : null;
    }
  };
}
async function withRemoteRuntimeFramingFallback(hostPublicKeyB64, dial) {
  const first = createRemoteRuntimeClientHandshake(hostPublicKeyB64, { probeV2: true });
  try {
    return await dial.attempt(first);
  } catch (error) {
    const refusal = dial.signal?.aborted ? null : first.v2Refusal(error);
    if (!refusal) {
      throw error;
    }
    if (refusal === "latched-host" && !await latchedHostPredatesV2Token(hostPublicKeyB64, dial)) {
      throw latchedHostRefusalError(error);
    }
  }
  return await dial.attempt(createRemoteRuntimeClientHandshake(hostPublicKeyB64, { probeV2: true }));
}
async function latchedHostPredatesV2Token(hostPublicKeyB64, dial) {
  let status;
  try {
    status = await dial.readStatus(
      createRemoteRuntimeClientHandshake(hostPublicKeyB64, { latchedHostCheck: true })
    );
  } catch (error) {
    if (isCredentialRefusal(error)) {
      throw error;
    }
    return false;
  }
  const capabilities = status.ok ? status.result.capabilities ?? [] : null;
  if (!capabilities || capabilities.includes(E2EE_V2_TOKEN_CAPABILITIES_RUNTIME_CAPABILITY)) {
    return false;
  }
  const store = remoteRuntimeE2EEV2HostLatchStore();
  store.unlatch(hostPublicKeyB64);
  framingPolicyFor(hostPublicKeyB64, store).noteV2HelloRefused();
  return true;
}
function latchedHostRefusalError(error) {
  const message = "This remote Orca runtime used newer encryption (E2EE v2) before and now refuses it. Update Orca on that host. If it is already up to date, something between this computer and the host is interfering with the connection.";
  return error instanceof RemoteRuntimeClientError ? new RemoteRuntimeClientError(error.code, message, {
    data: error.data,
    pairingStage: error.pairingStage,
    closeCode: error.closeCode
  }) : new Error(message);
}
function isCredentialRefusal(error) {
  return error instanceof RemoteRuntimeClientError && error.code === "unauthorized" && error.pairingStage === "access-grant";
}

// src/shared/remote-runtime/remote-runtime-connect-bound.ts
var REMOTE_RUNTIME_CONNECT_TIMEOUT_MS = 12e3;
var WS_HANDSHAKE_TIMEOUT_MESSAGE = "Opening handshake has timed out";
var REMOTE_RUNTIME_CONNECT_FAILURE_PHRASE = "Could not connect to the remote Orca runtime";
function remoteRuntimeConnectOptions(options, connectTimeoutMs) {
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the empty default stands in for an absent TOptions; every property it could carry is optional, and the spread below is the only use.
    ...options ?? {},
    // Both ws and net treat zero as unbounded; reject invalid overrides.
    handshakeTimeout: typeof connectTimeoutMs === "number" && Number.isFinite(connectTimeoutMs) && connectTimeoutMs > 0 ? connectTimeoutMs : REMOTE_RUNTIME_CONNECT_TIMEOUT_MS
  };
}
var DISPLAYABLE_ENDPOINT_HOST_RE = /^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i;
function endpointForDisplay(endpoint) {
  try {
    const { protocol, host } = new URL(endpoint);
    return DISPLAYABLE_ENDPOINT_HOST_RE.test(host) ? `${protocol}//${host}` : "the paired endpoint";
  } catch {
    return "the paired endpoint";
  }
}
function isRemoteRuntimeConnectTimeout(error) {
  return error instanceof Error && error.message === WS_HANDSHAKE_TIMEOUT_MESSAGE;
}
function remoteRuntimeConnectFailureMessage(error, endpoint) {
  if (!isRemoteRuntimeConnectTimeout(error)) {
    return `${REMOTE_RUNTIME_CONNECT_FAILURE_PHRASE}.`;
  }
  return `${REMOTE_RUNTIME_CONNECT_FAILURE_PHRASE} at ${endpointForDisplay(endpoint)}: the host did not answer, so anything running on it is unverifiable.`;
}

// src/shared/remote-runtime/requests/remote-runtime-prepared-request-admission.ts
var processRequestAdmissions = /* @__PURE__ */ new Set();
function prepareRemoteRuntimeRequest(pendingRequests, serialize) {
  if (pendingRequests.size >= REMOTE_RUNTIME_MAX_PENDING_REQUESTS || processRequestAdmissions.size >= REMOTE_RUNTIME_MAX_PROCESS_PENDING_REQUESTS) {
    throw remoteRuntimeRequestBusyError();
  }
  const serializedRequest = serialize();
  const retainedBytes = retainedRemoteRuntimeJsonStringBytes(serializedRequest);
  let alreadyRetainedBytes = 0;
  for (const pending of pendingRequests.values()) {
    alreadyRetainedBytes += pending.preparedRequest?.retainedBytes ?? 0;
  }
  if (retainedBytes > REMOTE_RUNTIME_MAX_PENDING_RPC_BYTES - alreadyRetainedBytes) {
    throw remoteRuntimeRequestBusyError();
  }
  const releaseProcessAdmission = reserveProcessRequestAdmission(retainedBytes);
  if (!releaseProcessAdmission) {
    throw remoteRuntimeRequestBusyError();
  }
  return { retainedBytes, serializedRequest, releaseProcessAdmission };
}
function takeRemoteRuntimePreparedRequest(pending) {
  const prepared = pending.preparedRequest;
  if (!prepared || prepared.serializedRequest === null) {
    return null;
  }
  const serializedRequest = prepared.serializedRequest;
  prepared.serializedRequest = null;
  return serializedRequest;
}
function releaseRemoteRuntimePreparedRequest(pending) {
  const prepared = pending.preparedRequest;
  if (!prepared) {
    return;
  }
  prepared.serializedRequest = null;
  prepared.releaseProcessAdmission();
  prepared.retainedBytes = 0;
  pending.preparedRequest = null;
}
function remoteRuntimeRequestBusyError() {
  return new RemoteRuntimeClientError(
    "remote_runtime_busy",
    "Remote runtime request limit reached; retry after pending requests finish."
  );
}
function reserveProcessRequestAdmission(retainedBytes) {
  let alreadyRetainedBytes = 0;
  for (const admission2 of processRequestAdmissions) {
    alreadyRetainedBytes += admission2.retainedBytes;
  }
  if (processRequestAdmissions.size >= REMOTE_RUNTIME_MAX_PROCESS_PENDING_REQUESTS || retainedBytes > REMOTE_RUNTIME_MAX_PROCESS_PENDING_RPC_BYTES - alreadyRetainedBytes) {
    return null;
  }
  const admission = { retainedBytes };
  processRequestAdmissions.add(admission);
  return () => {
    admission.retainedBytes = 0;
    processRequestAdmissions.delete(admission);
  };
}

// src/shared/remote-runtime/e2ee/node/paired-e2ee-node-compressed-frame.ts
var import_node_zlib = require("node:zlib");
var utf82 = new TextDecoder();
var NODE_COMPRESSED_FRAME_CODEC = {
  // Why sync: frames must reach consumers in arrival order, and a level-1 member inflates in microseconds.
  gunzip: (gzipped, outputLimit) => {
    const bytes = (0, import_node_zlib.gunzipSync)(gzipped, { maxOutputLength: outputLimit });
    return bytes.byteLength === bytes.buffer.byteLength ? bytes : new Uint8Array(bytes);
  },
  decodeUtf8: (bytes) => utf82.decode(bytes)
};

// src/shared/remote-runtime/remote-runtime-sealed-frame.ts
function readSealedFrame(data, isBinary) {
  if (!isBinary) {
    return data.toString();
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}
function acceptSealedReady(handshake, frame) {
  return typeof frame === "string" ? handshake.acceptReadyText(frame) : "invalid";
}
var SEALED_FRAME_FAILURE_MESSAGES = {
  undecryptable: "Remote Orca runtime returned an undecryptable frame.",
  corrupt_compressed: "Remote Orca runtime returned a corrupt compressed frame.",
  unexpected_binary: "Remote Orca runtime returned an unexpected binary frame."
};
function openSealedFrame(handshake, frame) {
  if (typeof frame === "string") {
    const text = handshake.channel.openText(frame);
    return text === null ? failed("undecryptable") : { kind: "text", text };
  }
  const bytes = handshake.channel.openBinary(frame);
  if (!bytes) {
    return failed("undecryptable");
  }
  if (handshake.framing !== "v2") {
    return { kind: "binary", bytes };
  }
  try {
    return inflateCompressedFrame(bytes, NODE_COMPRESSED_FRAME_CODEC) ?? { kind: "binary", bytes };
  } catch {
    return failed("corrupt_compressed");
  }
}
function openSealedText(handshake, frame) {
  const opened = openSealedFrame(handshake, frame);
  if (opened.kind === "text") {
    return opened;
  }
  const failure = opened.kind === "binary" ? "unexpected_binary" : opened.failure;
  return { kind: "failed", message: SEALED_FRAME_FAILURE_MESSAGES[failure] };
}
function failed(failure) {
  return { kind: "failed", failure };
}

// src/shared/remote-runtime/requests/remote-runtime-request-response-router.ts
var RemoteRuntimeRequestResponseRouter = class {
  constructor(options) {
    this.options = options;
    this.awaitingRequestId = options.statusRequestId ?? options.requestId;
    this.awaitingStatus = options.statusRequestId !== null;
  }
  options;
  state = "awaiting_ready";
  awaitingRequestId;
  awaitingStatus;
  get pairingStage() {
    return this.state === "awaiting_ready" ? "connect" : this.state === "awaiting_authenticated" ? "host-identity" : "runtime";
  }
  handleFrame(frame) {
    if (this.state === "awaiting_ready") {
      this.handleReadyFrame(frame);
      return;
    }
    const opened = openSealedText(this.options.handshake, frame);
    if (opened.kind === "failed") {
      this.options.finishError(
        new RemoteRuntimeClientError("invalid_runtime_response", opened.message, {
          pairingStage: this.state === "awaiting_authenticated" ? "host-identity" : this.pairingStage
        })
      );
      return;
    }
    const plaintext = opened.text;
    if (this.state === "awaiting_authenticated") {
      this.handleAuthenticatedFrame(plaintext);
      return;
    }
    this.handleRpcFrame(plaintext);
  }
  handleReadyFrame(frame) {
    const readyFrame = acceptSealedReady(this.options.handshake, frame);
    if (readyFrame !== "accepted") {
      this.options.finishError(
        new RemoteRuntimeClientError(
          "invalid_runtime_response",
          readyFrame === "invalid" ? "Remote Orca runtime returned an invalid E2EE handshake frame." : "Remote Orca runtime returned an unexpected E2EE handshake frame.",
          { pairingStage: "host-identity" }
        )
      );
      return;
    }
    this.state = "awaiting_authenticated";
    void this.sendAuth();
  }
  async sendAuth() {
    let frame;
    try {
      frame = await this.options.sealAuth();
    } catch (error) {
      this.options.finishError(
        error instanceof Error ? error : new RemoteRuntimeClientError("runtime_error", String(error))
      );
      return;
    }
    if (!this.options.isSettled()) {
      this.options.send(frame);
    }
  }
  handleAuthenticatedFrame(plaintext) {
    const authenticated = this.options.handshake.classifyAuthReply(plaintext);
    if (authenticated.kind === "invalid") {
      this.options.finishError(
        new RemoteRuntimeClientError(
          "invalid_runtime_response",
          "Remote Orca runtime returned an invalid E2EE auth frame.",
          { pairingStage: "host-identity" }
        )
      );
      return;
    }
    if (authenticated.kind !== "authenticated") {
      const code = authenticated.errorCode === "unauthorized" ? "unauthorized" : "invalid_runtime_response";
      this.options.finishError(
        new RemoteRuntimeClientError(code, "Remote Orca runtime rejected the pairing token.", {
          pairingStage: code === "unauthorized" ? "access-grant" : "host-identity"
        })
      );
      return;
    }
    this.state = "ready";
    if (this.options.serializedStatusRequest) {
      this.options.send(
        this.options.handshake.channel.sealText(this.options.serializedStatusRequest)
      );
      return;
    }
    this.options.sendRequestedRpc();
  }
  handleRpcFrame(plaintext) {
    let raw;
    try {
      raw = parseRemoteRuntimeJsonText(plaintext);
    } catch {
      this.invalidResponse("Remote Orca runtime returned an invalid response frame.");
      return;
    }
    if (isKeepaliveFrame(raw)) {
      this.options.refreshTimeout();
      return;
    }
    const parsed = RuntimeRpcEnvelopeSchema.safeParse(raw);
    if (!parsed.success || "_keepalive" in parsed.data) {
      this.invalidResponse("Remote Orca runtime returned an invalid response frame.");
      return;
    }
    if (parsed.data.id !== this.awaitingRequestId) {
      this.invalidResponse("Remote Orca runtime returned a mismatched response id.");
      return;
    }
    if (this.awaitingStatus && this.options.validateStatus) {
      try {
        this.options.validateStatus(parsed.data);
      } catch (error) {
        this.options.finishError(
          error instanceof Error ? error : new RemoteRuntimeClientError("runtime_error", String(error))
        );
        return;
      }
      this.awaitingStatus = false;
      this.awaitingRequestId = this.options.requestId;
      this.options.refreshTimeout();
      this.options.sendRequestedRpc(parsed.data.ok ? parsed.data.result : void 0);
      return;
    }
    this.options.finishResponse(parsed.data);
  }
  invalidResponse(message) {
    this.options.finishError(
      new RemoteRuntimeClientError("invalid_runtime_response", message, {
        pairingStage: "runtime"
      })
    );
  }
};

// src/shared/remote-runtime/requests/remote-runtime-request-preparation.ts
var import_node_crypto3 = require("node:crypto");
function serializePreparedRemoteRuntimeRequest(serialize, params, envelope, prepareRequest) {
  if (!prepareRequest) {
    return serialize(params, envelope);
  }
  let measured;
  const selected = prepareRequest({
    params,
    envelope,
    measure: (candidateParams, candidateEnvelope) => {
      const serialized = serialize(candidateParams, candidateEnvelope);
      measured = { params: candidateParams, envelope: candidateEnvelope, serialized };
      return Buffer.byteLength(serialized, "utf8");
    }
  });
  return measured && measured.params === selected.params && measured.envelope === selected.envelope ? measured.serialized : serialize(selected.params, selected.envelope);
}
async function prepareCurrentRuntimeRequest(args) {
  for (; ; ) {
    const commit = await args.guard?.(args.connection);
    if (!args.current()) {
      return;
    }
    if (performance.now() >= args.deadline) {
      args.expire();
      return;
    }
    if (commit?.() !== false) {
      args.consume();
      return;
    }
  }
}
function prepareRuntimeSocketRequest(connection, method, params, envelope, prepareRequest, validateStatus, selectAfterStatus) {
  const requestId = (0, import_node_crypto3.randomUUID)();
  const statusRequestId = validateStatus ? (0, import_node_crypto3.randomUUID)() : null;
  const serializedStatusRequest = statusRequestId ? serializeRemoteRuntimePayload({
    id: statusRequestId,
    deviceToken: connection.credential.deviceToken,
    method: "status.get"
  }) : null;
  const prepare2 = (selectedParams) => prepareRemoteRuntimeRequest(
    /* @__PURE__ */ new Map(),
    () => serializePreparedRemoteRuntimeRequest(
      (selected, selectedEnvelope) => serializeRemoteRuntimeRpcRequest({
        requestId,
        deviceToken: connection.credential.deviceToken,
        method,
        params: selected,
        envelope: selectedEnvelope
      }),
      selectedParams,
      envelope,
      prepareRequest
    )
  );
  const pendingRequest = {
    preparedRequest: selectAfterStatus && serializedStatusRequest ? prepareRemoteRuntimeRequest(/* @__PURE__ */ new Map(), () => serializedStatusRequest) : prepare2(params)
  };
  return { requestId, statusRequestId, serializedStatusRequest, prepare: prepare2, pendingRequest };
}

// src/shared/concurrency/timer-delay.ts
var MAX_TIMER_DELAY_MS = 2147483647;
function isSafeTimerDelayMs(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIMER_DELAY_MS;
}

// src/shared/remote-runtime/requests/remote-runtime-request-socket.ts
async function sendRemoteRuntimeRequestOnSocket(connection, method, params, timeoutMs, envelope, validateStatus, signal, clientCapabilities = [], requestSelection, prepareRequest, latchedHostCheck, prepareGuard, responseTimeoutMs) {
  throwIfSignalAborted(signal);
  if (!isSafeTimerDelayMs(timeoutMs) || !isSafeTimerDelayMs(responseTimeoutMs ?? timeoutMs)) {
    throw new RemoteRuntimeClientError(
      "invalid_argument",
      `Runtime request timeout must be an integer between 0 and ${MAX_TIMER_DELAY_MS}ms.`
    );
  }
  const { requestId, statusRequestId, serializedStatusRequest, prepare: prepare2, pendingRequest } = prepareRuntimeSocketRequest(
    connection,
    method,
    params,
    envelope,
    prepareRequest,
    Boolean(validateStatus),
    Boolean(requestSelection)
  );
  const attempt = (handshake) => new Promise((resolve, reject) => {
    let settled = false;
    let ws = null;
    let router;
    let keyedRequestUnsent = Boolean(envelope?.orchestrationRequestId);
    const cleanupSocketListeners = () => {
      signal?.removeEventListener("abort", onAbort);
      const socket = ws;
      if (!socket) {
        return;
      }
      socket.off("open", onOpen);
      socket.off("error", onError);
      socket.off("close", onClose);
      socket.off("message", onMessage);
      if (socket.readyState !== import_ws.default.CLOSED) {
        socket.on("error", ignoreSettledRemoteRuntimeSocketError);
      }
    };
    let phaseTimeoutMs = timeoutMs;
    let deadline = performance.now() + timeoutMs;
    let timeout = setTimeout(onTimeout, timeoutMs);
    function onTimeout() {
      finishError(
        new RemoteRuntimeClientError(
          "runtime_timeout",
          "Timed out waiting for the remote Orca runtime to respond.",
          {
            pairingStage: router.pairingStage,
            data: keyedRequestUnsent ? { requestSent: false } : void 0
          }
        )
      );
    }
    function onAbort() {
      finishError(abortSignalReason(signal));
    }
    function refreshTimeout() {
      deadline = performance.now() + phaseTimeoutMs;
      const refreshableTimeout = timeout;
      if (typeof refreshableTimeout.refresh === "function") {
        refreshableTimeout.refresh();
        return;
      }
      clearTimeout(timeout);
      timeout = setTimeout(onTimeout, phaseTimeoutMs);
    }
    function startResponseWait() {
      if (responseTimeoutMs !== void 0) {
        phaseTimeoutMs = responseTimeoutMs;
        deadline = performance.now() + phaseTimeoutMs;
        clearTimeout(timeout);
        timeout = setTimeout(onTimeout, phaseTimeoutMs);
      }
    }
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      try {
        cleanupSocketListeners();
        ws?.close();
      } catch {
      }
      if (result.ok === false) {
        reject(result.error);
      } else {
        resolve(result.response);
      }
    };
    const finishError = (error) => finish({ ok: false, error });
    const finishResponse = (response) => finish({ ok: true, response });
    let preparingSend = false;
    function sendRequestedRpc(status) {
      if (settled || preparingSend) {
        return;
      }
      preparingSend = true;
      startResponseWait();
      void sendPreparedRpc(status);
    }
    async function sendPreparedRpc(status) {
      try {
        if (requestSelection) {
          const selectedParams = requestSelection.paramsForStatus(status);
          releaseRemoteRuntimePreparedRequest(pendingRequest);
          pendingRequest.preparedRequest = prepare2(selectedParams);
        }
        await prepareCurrentRuntimeRequest({
          connection,
          guard: prepareGuard,
          current: () => !settled && !signal?.aborted && ws?.readyState === import_ws.default.OPEN,
          deadline,
          expire: onTimeout,
          consume: () => {
            const request = takeRemoteRuntimePreparedRequest(pendingRequest);
            if (request === null) {
              throw new RemoteRuntimeClientError(
                "remote_runtime_unavailable",
                "Remote Orca runtime request was released before it could be sent."
              );
            }
            const frame = handshake.channel.sealText(request);
            requestSelection?.onDispatch?.();
            keyedRequestUnsent = false;
            ws?.send(frame);
          }
        });
      } catch (error) {
        finishError(error instanceof Error ? error : new Error(String(error)));
      }
    }
    router = new RemoteRuntimeRequestResponseRouter({
      handshake,
      sealAuth: () => handshake.sealAuth(
        { kind: "token", deviceToken: connection.credential.deviceToken },
        { clientCapabilities: remoteRuntimeClientCapabilities(clientCapabilities) }
      ),
      isSettled: () => settled,
      serializedStatusRequest,
      requestId,
      statusRequestId,
      validateStatus,
      send: (frame) => ws?.send(frame),
      sendRequestedRpc,
      refreshTimeout,
      finishError,
      finishResponse
    });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    const dial = () => {
      if (settled || signal?.aborted) {
        return;
      }
      try {
        const connectOptions = remoteRuntimeConnectOptions({
          maxPayload: REMOTE_RUNTIME_MAX_WEBSOCKET_FRAME_BYTES
        });
        ws = new import_ws.default(connection.endpoint, connectOptions);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        finishError(
          new RemoteRuntimeClientError("invalid_argument", `Invalid remote endpoint: ${message}`)
        );
        return;
      }
      ws.once("open", onOpen);
      ws.once("error", onError);
      ws.on("close", onClose);
      ws.on("message", onMessage);
    };
    if (prepareGuard) {
      const prepareDial = () => prepareCurrentRuntimeRequest({
        connection,
        guard: prepareGuard,
        current: () => !settled && !signal?.aborted,
        deadline,
        expire: onTimeout,
        consume: dial
      });
      void prepareDial().catch(
        (error) => finishError(error instanceof Error ? error : new Error(String(error)))
      );
    } else {
      dial();
    }
    function onOpen() {
      ws?.send(handshake.helloText());
    }
    function onError(error) {
      finishError(
        new RemoteRuntimeClientError(
          "remote_runtime_unavailable",
          remoteRuntimeConnectFailureMessage(error, connection.endpoint),
          { pairingStage: router.pairingStage }
        )
      );
    }
    function onClose(code, reason) {
      if (!settled) {
        finishError(
          new RemoteRuntimeClientError(
            "remote_runtime_unavailable",
            formatRemoteRuntimeCloseMessage(code, reason),
            { pairingStage: router.pairingStage, closeCode: code }
          )
        );
      }
    }
    function onMessage(data, isBinary) {
      if (settled) {
        return;
      }
      router.handleFrame(readSealedFrame(data, isBinary));
    }
  });
  const dialed = latchedHostCheck ? attempt(latchedHostCheck) : withRemoteRuntimeFramingFallback(connection.hostPublicKeyB64, {
    attempt,
    signal,
    readStatus: (handshake) => sendRemoteRuntimeRequestOnSocket(
      connection,
      "status.get",
      void 0,
      timeoutMs,
      void 0,
      void 0,
      signal,
      clientCapabilities,
      void 0,
      void 0,
      handshake
    )
  });
  return await dialed.finally(() => releaseRemoteRuntimePreparedRequest(pendingRequest));
}

// src/shared/remote-runtime/pairing/remote-pairing-ticket-exchange.ts
var EXCHANGE_TIMEOUT_MS = 1e4;
function randomHexToken() {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function exchangeRemotePairingTicket(args) {
  if (!args.hostCapabilities?.includes(PAIRING_TICKET_EXCHANGE_RUNTIME_CAPABILITY)) {
    return args.pairingCode;
  }
  const deviceToken = randomHexToken();
  const send = args.send ?? sendRemoteRuntimeRequestOnSocket;
  try {
    const response = await send(
      pairedRuntimeConnectionFromOffer(args.offer),
      EXCHANGE_PAIRING_TICKET_METHOD,
      { deviceToken },
      args.timeoutMs ?? EXCHANGE_TIMEOUT_MS,
      void 0,
      void 0,
      void 0,
      void 0,
      void 0,
      void 0
    );
    if (!response.ok) {
      return args.pairingCode;
    }
    const exchanged = { ...args.offer, deviceToken };
    await send(
      pairedRuntimeConnectionFromOffer(exchanged),
      "status.get",
      void 0,
      args.timeoutMs ?? EXCHANGE_TIMEOUT_MS,
      void 0,
      void 0,
      void 0,
      void 0,
      void 0,
      void 0
    ).catch(() => void 0);
    return encodePairingOffer(exchanged);
  } catch {
    return args.pairingCode;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  exchangeRemotePairingTicket,
  pairedRuntimeConnectionFromOffer,
  parsePairingCode,
  sendRemoteRuntimeRequestOnSocket
});
