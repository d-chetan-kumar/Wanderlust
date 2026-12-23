const EventEmitter = require("events");

class AvailabilityBus extends EventEmitter {}

const bus = new AvailabilityBus();
bus.setMaxListeners(200);

function emitAvailabilityEvent(eventName, payload) {
  bus.emit(eventName, { ...payload, timestamp: new Date().toISOString() });
  if (payload && payload.listingId) {
    bus.emit(`listing:${payload.listingId}`, {
      event: eventName,
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }
}

module.exports = {
  bus,
  emitAvailabilityEvent,
};
