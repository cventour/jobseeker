export type ConnectorId = "gmail" | "calendar" | "whatsapp" | "linkedin" | "boards";

export interface ConnectorStatus {
  id: ConnectorId;
  label: string;
  connected: boolean;
  stubbed: true;
  detail: string;
}

export interface ChannelConnector {
  id: ConnectorId;
  label: string;
  status(): Promise<ConnectorStatus>;
  sync(): Promise<never>;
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
      detail: "Connector interface only in Phase 1. Use manual import or seed data.",
    };
  }

  async sync(): Promise<never> {
    throw new Error(`${this.label} connector is stubbed in Phase 1`);
  }
}

export function defaultConnectors(): ChannelConnector[] {
  return [
    new StubConnector("gmail", "Gmail"),
    new StubConnector("calendar", "Calendar"),
    new StubConnector("whatsapp", "WhatsApp"),
    new StubConnector("linkedin", "LinkedIn"),
    new StubConnector("boards", "Job boards"),
  ];
}
