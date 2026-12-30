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
    new StubConnector("whatsapp", "WhatsApp"),
    new StubConnector("linkedin", "LinkedIn"),
    new StubConnector("boards", "Job boards"),
  ];
}
