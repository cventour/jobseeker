import type { JobStore } from "../db/store.js";
import type { SecretStore } from "../secrets/keychain.js";
import { CalendarConnector } from "./calendar.js";
import { GmailConnector } from "./gmail.js";

export type ConnectorId = "gmail" | "calendar" | "whatsapp" | "linkedin" | "boards";

export interface ConnectorStatus {
  id: ConnectorId;
  label: string;
  connected: boolean;
  stubbed: boolean;
  scopes?: string[];
  lastSync?: string | null;
  detail: string;
}

export interface ChannelConnector {
  id: ConnectorId;
  label: string;
  status(): Promise<ConnectorStatus>;
  sync(): Promise<unknown>;
}

export class StubConnector implements ChannelConnector {
  readonly stubbed = true as const;
  constructor(
    readonly id: ConnectorId,
    readonly label: string,
  ) {}

  async status(): Promise<ConnectorStatus> {
    return {
      id: this.id,
      label: this.label,
      connected: false,
      stubbed: true,
      detail: "This connector is not part of the current Phase 2 slice.",
    };
  }

  async sync(): Promise<never> {
    throw new Error(`${this.label} connector is not available yet`);
  }
}

function channelStatus(
  store: JobStore | undefined,
  id: "linkedin" | "whatsapp",
  label: string,
): ChannelConnector {
  return {
    id,
    label,
    async status() {
      const raw = store?.getSetting(`lastChannel:${id}`);
      const last = raw ? (JSON.parse(raw) as { status?: string; detail?: string }) : null;
      const login = last?.status === "login";
      return {
        id,
        label,
        connected: last?.status === "ok",
        stubbed: false,
        detail: login
          ? (last?.detail ?? `${label} sign-in is required.`)
          : (last?.detail ??
            (id === "whatsapp"
              ? "WhatsApp digest is off until you turn it on and choose chats."
              : "LinkedIn messages are read from the inbox list. Nothing is sent.")),
      };
    },
    async sync() {
      throw new Error(`${label} is checked during the daily run`);
    },
  };
}

export function defaultConnectors(runtime?: {
  store: JobStore;
  secrets: SecretStore;
  clientId: () => string;
  fetchImpl?: typeof fetch;
}): ChannelConnector[] {
  const gmail = runtime
    ? new GmailConnector(runtime.store, runtime.secrets, runtime.clientId, runtime.fetchImpl)
    : new StubConnector("gmail", "Gmail");
  const calendar = runtime
    ? new CalendarConnector(runtime.store, runtime.secrets, runtime.clientId, runtime.fetchImpl)
    : new StubConnector("calendar", "Calendar");
  return [
    gmail,
    calendar,
    channelStatus(runtime?.store, "whatsapp", "WhatsApp"),
    channelStatus(runtime?.store, "linkedin", "LinkedIn messages"),
    new StubConnector("boards", "Job boards"),
  ];
}
