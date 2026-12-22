"use strict";

// A stand-in for the browser page. Any property read, call or construction
// succeeds and returns another stand-in; assigned properties read back.
// It lets the view files run in Node so that a pipeline can be driven to
// Completeness. Nothing that the views draw can be asserted through it.
function standIn() {
  const assigned = new Map();
  return new Proxy(function () {}, {
    get(_, key) {
      if (assigned.has(key)) return assigned.get(key);
      if (key === Symbol.iterator) return function* () {};
      if (key === Symbol.toPrimitive) return () => "";
      if (key === "then") return undefined;
      if (key === "length") return 0;
      const value = standIn();
      assigned.set(key, value);
      return value;
    },
    set(_, key, value) { assigned.set(key, value); return true; },
    apply() { return standIn(); },
    construct() { return standIn(); }
  });
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); }
  };
}

module.exports = {standIn, memoryStorage};
