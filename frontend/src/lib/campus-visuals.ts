export interface EventVisual {
  src: string;
  alt: string;
  position?: string;
}

export const EVENT_VISUALS: Record<string, EventVisual> = {
  "evt-1": {
    src: "/media/event-project-expo.jpg",
    alt: "Engineering students presenting a technical project",
    position: "center 54%",
  },
  "evt-2": {
    src: "/media/event-hackathon.jpg",
    alt: "Engineering students collaborating at a technology workshop",
    position: "center 75%",
  },
  "evt-3": {
    src: "/media/event-seminar.jpg",
    alt: "Students attending a professional engineering seminar",
    position: "center 55%",
  },
  "evt-4": {
    src: "/media/event-workshop.jpg",
    alt: "Engineer demonstrating a hands-on technical workshop",
  },
};

export function getEventVisual(eventId: string): EventVisual {
  return EVENT_VISUALS[eventId] ?? EVENT_VISUALS["evt-4"];
}