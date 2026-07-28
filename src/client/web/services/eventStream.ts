const NAMED_EVENTS = [
  "hello",
  "ready",
  "snapshot",
  "chat",
  "chat.message",
  "chat/message.created",
  "message.created",
  "message.updated",
  "message.removed",
  "translation.started",
  "translation.delta",
  "translation.completed",
  "translation.error",
  "settings.updated",
] as const;

export interface EventStreamHandlers {
  onOpen: (source: EventSource) => void | Promise<void>;
  onEvent: (eventName: string, event: MessageEvent<string>) => void;
  onError: () => void;
  onUnsupported: () => void;
}

export class EventStream {
  private source: EventSource | null = null;

  constructor(private readonly handlers: EventStreamHandlers) {}

  connect(url: string): boolean {
    this.close();
    if (!("EventSource" in window)) {
      this.handlers.onUnsupported();
      return false;
    }

    const source = new EventSource(url, { withCredentials: true });
    this.source = source;

    source.onopen = () => {
      if (this.source === source) {
        void this.handlers.onOpen(source);
      }
    };
    source.onmessage = (event) => {
      if (this.source === source) {
        this.handlers.onEvent("message", event);
      }
    };
    source.onerror = () => {
      if (this.source === source) {
        this.handlers.onError();
      }
    };

    for (const eventName of NAMED_EVENTS) {
      source.addEventListener(eventName, (event) => {
        if (this.source === source) {
          this.handlers.onEvent(
            eventName,
            event as MessageEvent<string>,
          );
        }
      });
    }
    return true;
  }

  isCurrent(source: EventSource): boolean {
    return this.source === source;
  }

  close(): void {
    this.source?.close();
    this.source = null;
  }
}
