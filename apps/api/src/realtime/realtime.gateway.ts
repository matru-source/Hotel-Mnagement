import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtUserPayload } from '@hrms/shared';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  namespace: '/realtime',
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const origin = client.handshake.headers.origin;
      const allowedOrigins =
        this.configService.get<string[]>('corsOrigins') || ['http://localhost:3000'];
      if (origin && !allowedOrigins.includes(origin)) {
        this.logger.warn(`Rejected Socket.IO connection from disallowed origin: ${origin}`);
        client.disconnect(true);
        return;
      }

      const token =
        (client.handshake.auth?.token as string | undefined) ||
        this.extractBearerToken(client.handshake.headers.authorization);

      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtUserPayload>(token, {
        secret: this.configService.get<string>('jwt.accessSecret'),
      });

      client.data.user = payload;
      await client.join(`org:${payload.organizationId}`);

      for (const propertyId of payload.propertyIds || []) {
        await client.join(`property:${propertyId}`);
      }
      for (const role of payload.roles || []) {
        await client.join(`org:${payload.organizationId}:role:${role}`);
      }

      client.emit('connection:ready', {
        userId: payload.sub,
        organizationId: payload.organizationId,
        rooms: Array.from(client.rooms),
      });
    } catch {
      this.logger.warn(`Rejected unauthorized Socket.IO connection (${client.id})`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  emitToOrganization(organizationId: string, event: string, data: unknown): void {
    this.server?.to(`org:${organizationId}`).emit(event, data);
  }

  emitToProperty(propertyId: string, event: string, data: unknown): void {
    this.server?.to(`property:${propertyId}`).emit(event, data);
  }

  private extractBearerToken(header?: string): string | undefined {
    if (!header) return undefined;
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() === 'bearer' && token) {
      return token;
    }
    return undefined;
  }
}
