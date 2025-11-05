const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const cors = require('cors');

/**
 * Socket.IO Server - Real-time communication with frontend
 */

class SocketServer {
  constructor(port = 3000) {
    this.port = port;
    this.app = express();
    this.server = http.createServer(this.app);
    this.io = socketIO(this.server, {
      cors: {
        origin: '*',
        methods: ['GET', 'POST']
      }
    });
    
    this.connectedClients = new Set();
    this.stats = {
      totalConnections: 0,
      messagesEmitted: 0
    };

    this.setupMiddleware();
    this.setupRoutes();
    this.setupSocketHandlers();
  }

  /**
   * Setup Express middleware
   */
  setupMiddleware() {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.static('public'));
  }

  /**
   * Setup REST API routes
   */
  setupRoutes() {
    // Health check
    this.app.get('/health', (req, res) => {
      res.json({
        status: 'ok',
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
      });
    });

    // Get stats
    this.app.get('/api/stats', (req, res) => {
      res.json({
        socket: {
          connectedClients: this.connectedClients.size,
          ...this.stats
        }
      });
    });

    // Serve frontend
    this.app.get('/', (req, res) => {
      res.sendFile(__dirname + '/../../frontend/index.html');
    });
  }

  /**
   * Setup Socket.IO event handlers
   */
  setupSocketHandlers() {
    this.io.on('connection', (socket) => {
      this.stats.totalConnections++;
      this.connectedClients.add(socket.id);
      
      console.log(`✓ Client connected: ${socket.id} (Total: ${this.connectedClients.size})`);

      socket.on('disconnect', () => {
        this.connectedClients.delete(socket.id);
        console.log(`✗ Client disconnected: ${socket.id} (Total: ${this.connectedClients.size})`);
      });

      // Send initial connection message
      socket.emit('connected', {
        clientId: socket.id,
        timestamp: Date.now()
      });
    });
  }

  /**
   * Emit calculation result to all connected clients
   */
  emitResult(calculation) {
    if (this.connectedClients.size === 0) {
      return; // No clients connected
    }

    const event = calculation.sensorId;
    const payload = {
      sensorId: calculation.sensorId,
      result: calculation.result,
      timestamp: calculation.timestamp,
      variables: calculation.variables,
      reliability: calculation.reliability,
      warnings: calculation.warnings,
      freshness: calculation.freshness
    };

    this.io.emit(event, payload);
    this.io.emit('calculation', payload); // Generic event
    
    this.stats.messagesEmitted++;

    console.log(`→ Emitted result for ${calculation.sensorId}:`, calculation.result);
  }

  /**
   * Emit system status
   */
  emitStatus(status) {
    this.io.emit('system_status', status);
  }

  /**
   * Emit error
   */
  emitError(error) {
    this.io.emit('error', {
      message: error.message,
      timestamp: Date.now()
    });
  }

  /**
   * Start server
   */
  async start() {
    return new Promise((resolve) => {
      this.server.listen(this.port, () => {
        console.log(`✓ Socket.IO server running on port ${this.port}`);
        console.log(`  http://localhost:${this.port}`);
        resolve();
      });
    });
  }

  /**
   * Stop server
   */
  stop() {
    this.server.close();
    console.log('Socket.IO server stopped');
  }
}

module.exports = SocketServer;