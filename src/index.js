require('dotenv').config();
const fs = require('fs');
const path = require('path');
const MQTTClient = require('./mqtt-client');
const DataBuffer = require('./data-buffer');
const FormulaEngine = require('./formula-engine');
const SocketServer = require('./socket-server');

/**
 * Virtual Sensor Main Application
 * Coordinates MQTT reception, data buffering, formula evaluation, and Socket.IO emission
 */

class VirtualSensor {
  constructor() {
    this.config = this.loadConfig();
    this.dataBuffer = new DataBuffer();
    this.formulaEngine = new FormulaEngine(this.dataBuffer);
    this.mqttClient = null;
    this.socketServer = null;
    this.periodicTimer = null;
  }

  /**
   * Load configuration
   */
  loadConfig() {
    // Load formula configurations
    const formulaConfigPath = path.join(__dirname, '../config/formulas.json');
    const formulaConfig = JSON.parse(fs.readFileSync(formulaConfigPath, 'utf8'));

    return {
      mqtt: {
        brokerUrl: process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883',
        username: process.env.MQTT_USERNAME,
        password: process.env.MQTT_PASSWORD,
        subscribeTopic: process.env.MQTT_SUBSCRIBE_TOPIC || 'iot/data',
        publishTopic: process.env.MQTT_PUBLISH_TOPIC || 'virtual/results',
        masterKey: process.env.MASTER_KEY || 'default_master_key_change_this'
      },
      socket: {
        port: parseInt(process.env.PORT || '3000')
      },
      formulas: formulaConfig.virtual_sensors || [],
      periodicInterval: parseInt(process.env.PERIODIC_INTERVAL || '10000') // 10 seconds
    };
  }

  /**
   * Initialize all components
   */
  async initialize() {
    console.log('=================================');
    console.log('Virtual Sensor System Starting...');
    console.log('=================================\n');

    try {
      // Initialize MQTT Client
      this.mqttClient = new MQTTClient(this.config.mqtt);
      await this.mqttClient.connect();

      // Initialize Socket.IO Server
      this.socketServer = new SocketServer(this.config.socket.port);
      await this.socketServer.start();

      // Load formula configurations
      this.formulaEngine.loadConfigs(this.config.formulas);

      // Setup event handlers
      this.setupEventHandlers();

      // Start periodic calculation (for periodic strategy sensors)
      this.startPeriodicCalculation();

      console.log('\n=================================');
      console.log('✓ Virtual Sensor System Ready');
      console.log('=================================\n');

      // Emit system status
      this.socketServer.emitStatus({
        status: 'online',
        timestamp: Date.now(),
        virtualSensors: this.config.formulas.length
      });

    } catch (error) {
      console.error('Initialization failed:', error);
      process.exit(1);
    }
  }

  /**
   * Setup event handlers
   */
  setupEventHandlers() {
    // Handle new data from IoT devices
    this.mqttClient.onMessage((deviceId, values, timestamp) => {
      // Update data buffer
      this.dataBuffer.update(deviceId, values, timestamp);

      // Trigger calculation for affected sensors (on_trigger strategy)
      const results = this.formulaEngine.processDeviceUpdate(deviceId, values, timestamp);

      // Emit results via Socket.IO
      results.forEach(result => {
        this.socketServer.emitResult(result);

        // Optionally publish to MQTT
        if (result.success) {
          const publishTopic = `${this.config.mqtt.publishTopic}/${result.sensorId}`;
          this.mqttClient.publish(publishTopic, {
            sensorId: result.sensorId,
            result: result.result,
            timestamp: result.timestamp,
            reliability: result.reliability
          });
        }
      });
    });

    // Periodic cleanup of old data
    setInterval(() => {
      const removed = this.dataBuffer.cleanup(300000); // 5 minutes
      if (removed > 0) {
        console.log(`Cleaned up ${removed} stale device(s) from buffer`);
      }
    }, 60000); // Run every minute

    // Log stats periodically
    setInterval(() => {
      this.logStats();
    }, 30000); // Every 30 seconds
  }

  /**
   * Start periodic calculation for sensors with periodic strategy
   */
  startPeriodicCalculation() {
    const periodicSensors = this.config.formulas.filter(
      config => config.strategy === 'periodic'
    );

    if (periodicSensors.length === 0) {
      return;
    }

    console.log(`Starting periodic calculation for ${periodicSensors.length} sensor(s)`);

    this.periodicTimer = setInterval(() => {
      const results = this.formulaEngine.calculateAll();

      results.forEach(result => {
        this.socketServer.emitResult(result);

        if (result.success) {
          const publishTopic = `${this.config.mqtt.publishTopic}/${result.sensorId}`;
          this.mqttClient.publish(publishTopic, {
            sensorId: result.sensorId,
            result: result.result,
            timestamp: result.timestamp,
            reliability: result.reliability
          });
        }
      });
    }, this.config.periodicInterval);
  }

  /**
   * Log system statistics
   */
  logStats() {
    console.log('\n--- System Stats ---');
    console.log('MQTT:', this.mqttClient.getStats());
    console.log('Socket.IO:', this.socketServer.stats);
    console.log('Data Buffer:', this.dataBuffer.getStats());
    console.log('Virtual Sensors:', this.formulaEngine.getStats());
    console.log('-------------------\n');
  }

  /**
   * Graceful shutdown
   */
  async shutdown() {
    console.log('\nShutting down gracefully...');

    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
    }

    if (this.mqttClient) {
      this.mqttClient.disconnect();
    }

    if (this.socketServer) {
      this.socketServer.stop();
    }

    console.log('✓ Shutdown complete');
    process.exit(0);
  }
}

// Start the application
const virtualSensor = new VirtualSensor();

virtualSensor.initialize().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

// Handle graceful shutdown
process.on('SIGINT', () => virtualSensor.shutdown());
process.on('SIGTERM', () => virtualSensor.shutdown());

module.exports = VirtualSensor;