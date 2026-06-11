import { Server } from 'socket.io';
import { Server as HttpServer } from 'http';

let io: Server;

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()) || ['*'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    console.log('Client connected to socket.io:', socket.id);

    // Basic connection handler, usually a manager subscribing to calendar updates.
    socket.on('disconnect', () => {
      console.log('Client disconnected:', socket.id);
    });
  });

  return io;
};

export const emitStatusUpdate = (userId: string, statusPayload: any) => {
  if (io) {
    io.emit('statusUpdate', { userId, ...statusPayload });
  }
};
