export enum Direction {
  Input = 'input',
  Output = 'output',
}

export enum ContentType {
  Text = 'text',
  File = 'file',
}

export interface DiscoveryEvent {
  eventId: string;
  tenantId: string;
  user: string;
  appDomain: string;

  timestamp: number;
  direction: Direction;
  contentType: ContentType;
}

export interface IngestResult {
  received: number;

  accepted: number;

  duplicates: number;
}
