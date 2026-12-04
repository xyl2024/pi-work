"use strict";

const NODE_RUNTIME_FLAGS = Object.freeze([
  "--max-semi-space-size=2",
  "--max-old-space-size=384",
]);

function nodeCommandArgs(entryArgs) {
  return [...NODE_RUNTIME_FLAGS, ...entryArgs];
}

module.exports = { NODE_RUNTIME_FLAGS, nodeCommandArgs };
