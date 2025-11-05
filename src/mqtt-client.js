const mqtt = require('mqtt');
const CryptoManager = require('./crypto');

/**
 * MQTT Client - Handles communication with IoT devices via MQTT broker
 */

class MQTTClient {
  constructor(config) {
    this.config = config;
    this.client = null;
    this.cryptoManager = new CryptoManager(config.masterKey);
    this.messageHandlers = [];
    this.stats = {
      messagesReceived: 0,
      messagesPublished: 0,
      authenticationFailures: 0,
      decryptionFailures: 0
    };
  }

  /**
   * Connect to MQTT broker
   */
  async connect() {
    return new Promise((resolve, reject) => {
      console.log('Connecting to MQTT broker...');
      
      this.client = mqtt.connect(this.config.brokerUrl, {
        username: this.config.username,
        password: this.config.password,
        clientId: this.config.clientId || `virtual_sensor_${Date.now()}`,
        clean: true,
        reconnectPeriod: 5000
      });

      this.client.on('connect', () => {
        console.log('✓ Connected to MQTT broker');
        this.subscribe();
        resolve();
      });

      this.client.on('error', (error) => {
        console.error('MQTT connection error:', error);
        reject(error);
      });

      this.client.on('message', (topic, message) => {
        this.handleMessage(topic, message);
      });

      this.client.on('reconnect', () => {
        console.log('Reconnecting to MQTT broker...');
      });

      this.client.on('offline', () => {
        console.log('MQTT client offline');
      });
    });
  }

  /**
   * Subscribe to IoT device topics
   */
  subscribe() {
    const topic = this.config.subscribeTopic || 'iot/data';
    
    this.client.subscribe(topic, (error) => {
      if (error) {
        console.error('Subscription error:', error);
      } else {
        console.log(`✓ Subscribed to topic: ${topic}`);
      }
    });
  }

  /**
   * Handle incoming MQTT message
   */
  async handleMessage(topic, message) {
    this.stats.messagesReceived++;

    try {
      // Parse message
      const payload = JSON.parse(message.toString());
      const { device_id, timestamp, data, iv, signature } = payload;

      // Validate required fields
      if (!device_id || !timestamp || !data || !iv || !signature) {
        console.error('Invalid message format - missing required fields');
        return;
      }

      // Verify timestamp (prevent replay attacks)
      if (!this.cryptoManager.isTimestampValid(timestamp)) {
        console.error(`Timestamp validation failed for ${device_id}`);
        this.stats.authenticationFailures++;
        return;
      }

      // Verify signature (authenticate sender)
      const isValid = this.cryptoManager.verifySignature(
        device_id,
        timestamp,
        data,
        iv,
        signature
      );

      if (!isValid) {
        console.error(`Authentication failed for ${device_id}`);
        this.stats.authenticationFailures++;
        return;
      }

      // Decrypt data
      const decryptedData = this.cryptoManager.decrypt(device_id, data, iv);

      console.log(`✓ Message from ${device_id}:`, decryptedData);

      // Trigger message handlers
      this.messageHandlers.forEach(handler => {
        handler(device_id, decryptedData.values, timestamp);
      });

    } catch (error) {
      console.error('Message processing error:', error.message);
      this.stats.decryptionFailures++;
    }
  }

  /**
   * Register message handler
   */
  onMessage(handler) {
    this.messageHandlers.push(handler);
  }

  /**
   * Publish result to MQTT (optional)
   */
  publish(topic, data) {
    if (!this.client || !this.client.connected) {
      console.error('Cannot publish - MQTT client not connected');
      return false;
    }

    const message = JSON.stringify(data);
    
    this.client.publish(topic, message, { qos: 1 }, (error) => {
      if (error) {
        console.error('Publish error:', error);
      } else {
        this.stats.messagesPublished++;
      }
    });

    return true;
  }

  /**
   * Get MQTT client statistics
   */
  getStats() {
    return {
      ...this.stats,
      connected: this.client ? this.client.connected : false
    };
  }

  /**
   * Disconnect from broker
   */
  disconnect() {
    if (this.client) {
      this.client.end();
      console.log('Disconnected from MQTT broker');
    }
  }
}

module.exports = MQTTClient;