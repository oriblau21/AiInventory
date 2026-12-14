/** The values the browser extension reports. */
export enum Direction {
  Input = 'input',
  Output = 'output',
}

export enum ContentType {
  Text = 'text',
  File = 'file',
}

/** A validated, normalized discovery event, as the store receives it. */
export interface DiscoveryEvent {
  eventId: string;
  tenantId: string;
  user: string;
  appDomain: string;
  /** Epoch milliseconds (UTC). */
  timestamp: number;
  direction: Direction;
  contentType: ContentType;
}

export interface IngestResult {
  /** Events in the request. */
  received: number;
  /** Events stored for the first time. */
  accepted: number;
  /** Events whose event_id was already stored (or repeated in the batch). */
  duplicates: number;
}
