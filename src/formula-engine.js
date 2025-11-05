const math = require('mathjs');

/**
 * Formula Engine - Evaluates dynamic formulas with configurable strategies
 * Supports different calculation approaches for handling sensor delays
 */

class FormulaEngine {
  constructor(dataBuffer) {
    this.dataBuffer = dataBuffer;
    this.virtualSensors = new Map();
    this.calculationHistory = new Map();
  }

  /**
   * Load virtual sensor configurations
   */
  loadConfigs(configs) {
    configs.forEach(config => {
      this.virtualSensors.set(config.id, config);
    });
    console.log(`Loaded ${configs.length} virtual sensor configurations`);
  }

  /**
   * Get virtual sensors that use a specific device
   */
  getSensorsByDevice(deviceId) {
    const sensors = [];
    
    this.virtualSensors.forEach((config, sensorId) => {
      const usesDevice = config.inputs.some(input => input.device === deviceId);
      if (usesDevice) {
        sensors.push(config);
      }
    });

    return sensors;
  }

  /**
   * Decide if calculation should be performed based on strategy
   */
  shouldCalculate(config, freshness) {
    const strategy = config.strategy || 'on_trigger';
    const maxAge = config.max_input_age || 30000;
    const allowPartial = config.allow_partial || false;

    switch (strategy) {
      case 'wait_all':
        // Only calculate when all inputs are fresh
        return Object.values(freshness).every(f => f.available && f.age <= maxAge);

      case 'on_trigger':
        // Calculate on any new data, use last known values for others
        if (allowPartial) {
          // At least one input should be fresh
          return Object.values(freshness).some(f => f.available && f.age <= maxAge);
        } else {
          // All inputs must be available (but can be stale)
          return Object.values(freshness).every(f => f.available);
        }

      case 'periodic':
        // Will be handled by external scheduler
        return Object.values(freshness).some(f => f.available);

      default:
        return false;
    }
  }

  /**
   * Calculate result for a virtual sensor
   */
  calculate(config) {
    try {
      // Get data freshness
      const freshness = this.dataBuffer.getFreshness(config.inputs);

      // Check if we should calculate
      if (!this.shouldCalculate(config, freshness)) {
        return {
          success: false,
          reason: 'insufficient_data',
          sensorId: config.id,
          freshness
        };
      }

      // Extract variables
      const variables = this.dataBuffer.extractVariables(
        config.inputs,
        config.default_values || {}
      );

      // Check for null values
      const hasNulls = Object.values(variables).some(v => v === null);
      if (hasNulls && !config.allow_partial) {
        return {
          success: false,
          reason: 'missing_values',
          sensorId: config.id,
          variables,
          freshness
        };
      }

      // Evaluate formula
      const result = math.evaluate(config.formula, variables);

      // Generate warnings
      const warnings = [];
      const maxAge = config.max_input_age || 30000;

      Object.entries(freshness).forEach(([variable, info]) => {
        if (info.age > maxAge) {
          warnings.push({
            variable,
            device: info.device,
            age: info.age,
            message: `Data from ${info.device} is ${Math.round(info.age / 1000)}s old (max: ${maxAge / 1000}s)`
          });
        }
      });

      // Calculate reliability score (0-100)
      const ageValues = Object.values(freshness).map(f => f.age);
      const maxObservedAge = Math.max(...ageValues);
      const reliability = maxObservedAge <= maxAge ? 100 : 
                         Math.max(0, 100 - ((maxObservedAge - maxAge) / maxAge) * 100);

      // Store calculation history
      const calculation = {
        sensorId: config.id,
        timestamp: Date.now(),
        result,
        variables,
        freshness,
        warnings,
        reliability: Math.round(reliability),
        formula: config.formula
      };

      this.addToHistory(config.id, calculation);

      return {
        success: true,
        ...calculation
      };

    } catch (error) {
      return {
        success: false,
        reason: 'calculation_error',
        sensorId: config.id,
        error: error.message
      };
    }
  }

  /**
   * Process new data from a device - trigger-based calculation
   */
  processDeviceUpdate(deviceId, values, timestamp) {
    const affectedSensors = this.getSensorsByDevice(deviceId);
    const results = [];

    affectedSensors.forEach(config => {
      const result = this.calculate(config);
      if (result.success) {
        results.push(result);
      }
    });

    return results;
  }

  /**
   * Calculate all virtual sensors (for periodic strategy)
   */
  calculateAll() {
    const results = [];

    this.virtualSensors.forEach((config, sensorId) => {
      if (config.strategy === 'periodic') {
        const result = this.calculate(config);
        if (result.success) {
          results.push(result);
        }
      }
    });

    return results;
  }

  /**
   * Add calculation to history (keep last 100 per sensor)
   */
  addToHistory(sensorId, calculation) {
    if (!this.calculationHistory.has(sensorId)) {
      this.calculationHistory.set(sensorId, []);
    }

    const history = this.calculationHistory.get(sensorId);
    history.push(calculation);

    // Keep only last 100
    if (history.length > 100) {
      history.shift();
    }
  }

  /**
   * Get calculation history for a sensor
   */
  getHistory(sensorId, limit = 10) {
    const history = this.calculationHistory.get(sensorId) || [];
    return history.slice(-limit);
  }

  /**
   * Get statistics for all virtual sensors
   */
  getStats() {
    const stats = {};

    this.virtualSensors.forEach((config, sensorId) => {
      const history = this.calculationHistory.get(sensorId) || [];
      const lastCalculation = history[history.length - 1];

      stats[sensorId] = {
        name: config.name,
        strategy: config.strategy,
        totalCalculations: history.length,
        lastCalculation: lastCalculation ? {
          timestamp: lastCalculation.timestamp,
          result: lastCalculation.result,
          reliability: lastCalculation.reliability,
          warnings: lastCalculation.warnings.length
        } : null
      };
    });

    return stats;
  }
}

module.exports = FormulaEngine;