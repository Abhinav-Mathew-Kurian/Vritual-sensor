/**
 * Data Buffer - Stores latest values from each IoT device with timestamps
 * Handles different frequencies and delayed sensors
 */

class DataBuffer {
  constructor() {
    this.buffer = new Map();
    this.updateCallbacks = [];
  }

  /**
   * Update buffer with new data from a device
   */
  update(deviceId, values, timestamp) {
    const now = Date.now();
    
    this.buffer.set(deviceId, {
      values: values,
      timestamp: timestamp,
      receivedAt: now,
      age: 0 // Will be calculated dynamically
    });

    // Trigger callbacks for affected virtual sensors
    this.updateCallbacks.forEach(callback => {
      callback(deviceId, values, timestamp);
    });

    return true;
  }

  /**
   * Get data for a specific device
   */
  get(deviceId) {
    const data = this.buffer.get(deviceId);
    if (!data) return null;

    // Calculate current age
    const age = Date.now() - data.receivedAt;
    return {
      ...data,
      age
    };
  }

  /**
   * Get all devices data
   */
  getAll() {
    const result = {};
    const now = Date.now();

    this.buffer.forEach((data, deviceId) => {
      result[deviceId] = {
        ...data,
        age: now - data.receivedAt
      };
    });

    return result;
  }

  /**
   * Check if device has sent data
   */
  has(deviceId) {
    return this.buffer.has(deviceId);
  }

  /**
   * Get data freshness for specific inputs
   */
  getFreshness(inputs) {
    const freshness = {};

    inputs.forEach(input => {
      const data = this.get(input.device);
      freshness[input.variable] = {
        device: input.device,
        position: input.position,
        age: data ? data.age : Infinity,
        available: data !== null,
        value: data ? data.values[input.position] : null
      };
    });

    return freshness;
  }

  /**
   * Extract variables for formula evaluation
   */
  extractVariables(inputs, defaultValues = {}) {
    const variables = {};

    inputs.forEach(input => {
      const data = this.get(input.device);
      
      if (data && data.values[input.position] !== undefined) {
        variables[input.variable] = data.values[input.position];
      } else if (defaultValues[input.variable] !== undefined) {
        variables[input.variable] = defaultValues[input.variable];
      } else {
        variables[input.variable] = null;
      }
    });

    return variables;
  }

  /**
   * Check if all required inputs are available and fresh
   */
  canCalculate(inputs, maxAge = 30000, allowPartial = false) {
    let availableCount = 0;
    let freshCount = 0;

    for (const input of inputs) {
      const data = this.get(input.device);

      if (data) {
        availableCount++;
        if (data.age <= maxAge) {
          freshCount++;
        }
      }
    }

    if (allowPartial) {
      // At least one fresh input required
      return freshCount > 0;
    } else {
      // All inputs must be fresh
      return freshCount === inputs.length;
    }
  }

  /**
   * Register callback for data updates
   */
  onUpdate(callback) {
    this.updateCallbacks.push(callback);
  }

  /**
   * Clear old data (optional cleanup)
   */
  cleanup(maxAge = 300000) { // 5 minutes
    const now = Date.now();
    const toDelete = [];

    this.buffer.forEach((data, deviceId) => {
      if (now - data.receivedAt > maxAge) {
        toDelete.push(deviceId);
      }
    });

    toDelete.forEach(deviceId => this.buffer.delete(deviceId));
    
    return toDelete.length;
  }

  /**
   * Get buffer statistics
   */
  getStats() {
    const devices = Array.from(this.buffer.keys());
    const now = Date.now();

    return {
      totalDevices: devices.length,
      devices: devices.map(deviceId => {
        const data = this.buffer.get(deviceId);
        return {
          deviceId,
          age: now - data.receivedAt,
          valueCount: data.values.length,
          lastUpdate: new Date(data.receivedAt).toISOString()
        };
      })
    };
  }
}

module.exports = DataBuffer;