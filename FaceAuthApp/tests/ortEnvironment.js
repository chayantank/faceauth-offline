/** Jest gives tests their own Float32Array. onnxruntime-node only takes Node's, so share it. */
const { TestEnvironment } = require('jest-environment-node');

module.exports = class extends TestEnvironment {
  constructor(...args) {
    super(...args);
    this.global.Float32Array = Float32Array;
  }
};
