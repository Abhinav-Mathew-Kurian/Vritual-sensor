const crypto = require('crypto');

/**
 * Crypto utilities for IoT device authentication and encryption
 */

class CryptoManager {
  constructor(masterKey) {
    this.masterKey = masterKey;
    this.algorithm = 'aes-256-cbc';
    this.keyLength = 32; // 256 bits
  }

  /**
   * Derive device-specific key from master key and device ID
   * This allows adding new devices without storing individual keys
   */
  deriveDeviceKey(deviceId) {
    return crypto
      .createHmac('sha256', this.masterKey)
      .update(deviceId)
      .digest();
  }

  /**
   * Decrypt data from IoT device
   */
  decrypt(deviceId, encryptedData, iv) {
    try {
      const deviceKey = this.deriveDeviceKey(deviceId);
      const decipher = crypto.createDecipheriv(
        this.algorithm,
        deviceKey,
        Buffer.from(iv, 'base64')
      );

      let decrypted = decipher.update(encryptedData, 'base64', 'utf8');
      decrypted += decipher.final('utf8');

      return JSON.parse(decrypted);
    } catch (error) {
      throw new Error(`Decryption failed for ${deviceId}: ${error.message}`);
    }
  }

  /**
   * Verify HMAC signature to authenticate sender
   */
  verifySignature(deviceId, timestamp, encryptedData, iv, signature) {
    const deviceKey = this.deriveDeviceKey(deviceId);
    const message = `${deviceId}${timestamp}${encryptedData}${iv}`;
    
    const expectedSignature = crypto
      .createHmac('sha256', deviceKey)
      .update(message)
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expectedSignature, 'hex')
    );
  }

  /**
   * Check if timestamp is within acceptable range (prevent replay attacks)
   */
  isTimestampValid(timestamp, maxAgeMs = 300000) { // 5 minutes default
    const now = Date.now();
    const age = now - timestamp;
    return age >= 0 && age <= maxAgeMs;
  }

  /**
   * Encrypt data (for IoT simulators)
   */
  encrypt(deviceId, data) {
    const deviceKey = this.deriveDeviceKey(deviceId);
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(this.algorithm, deviceKey, iv);

    let encrypted = cipher.update(JSON.stringify(data), 'utf8', 'base64');
    encrypted += cipher.final('base64');

    return {
      encrypted,
      iv: iv.toString('base64')
    };
  }

  /**
   * Generate signature (for IoT simulators)
   */
  generateSignature(deviceId, timestamp, encryptedData, iv) {
    const deviceKey = this.deriveDeviceKey(deviceId);
    const message = `${deviceId}${timestamp}${encryptedData}${iv}`;
    
    return crypto
      .createHmac('sha256', deviceKey)
      .update(message)
      .digest('hex');
  }
}

module.exports = CryptoManager;