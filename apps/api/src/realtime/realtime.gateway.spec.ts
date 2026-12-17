import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import configuration from '../config/configuration';
import { RealtimeGateway } from './realtime.gateway';

describe('RealtimeGateway & Configuration', () => {
  const originalPort = process.env.PORT;
  const originalApiPort = process.env.API_PORT;

  afterEach(() => {
    if (originalPort === undefined) delete process.env.PORT;
    else process.env.PORT = originalPort;
    if (originalApiPort === undefined) delete process.env.API_PORT;
    else process.env.API_PORT = originalApiPort;
  });

  it('resolves port precedence PORT -> API_PORT -> 4000', () => {
    delete process.env.PORT;
    delete process.env.API_PORT;
    expect(configuration().port).toBe(4000);

    process.env.API_PORT = '4500';
    expect(configuration().port).toBe(4500);

    process.env.PORT = '10000';
    expect(configuration().port).toBe(10000);
  });

  it('rejects Socket.IO connection from disallowed origin and allows configured CORS_ORIGINS', async () => {
    const jwtMock = {
      verifyAsync: jest.fn().mockResolvedValue({
        sub: 'user-1',
        organizationId: 'org-1',
        propertyIds: ['prop-1'],
        roles: ['RECEPTION'],
      }),
    } as unknown as JwtService;

    const configMock = {
      get: jest.fn((key: string) => {
        if (key === 'corsOrigins') return ['http://localhost:3000', 'https://app.hotel.example'];
        if (key === 'jwt.accessSecret') return 'test-secret';
        return undefined;
      }),
    } as unknown as ConfigService;

    const gateway = new RealtimeGateway(jwtMock, configMock);

    const disallowedSocket: any = {
      id: 'sock-bad',
      handshake: {
        headers: { origin: 'https://evil.example.com' },
        auth: { token: 'valid-jwt' },
      },
      data: {},
      rooms: new Set(),
      join: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    await gateway.handleConnection(disallowedSocket);
    expect(disallowedSocket.disconnect).toHaveBeenCalledWith(true);
    expect(disallowedSocket.emit).not.toHaveBeenCalled();

    const allowedSocket: any = {
      id: 'sock-ok',
      handshake: {
        headers: { origin: 'http://localhost:3000' },
        auth: { token: 'valid-jwt' },
      },
      data: {},
      rooms: new Set(['org:org-1']),
      join: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    await gateway.handleConnection(allowedSocket);
    expect(allowedSocket.disconnect).not.toHaveBeenCalled();
    expect(allowedSocket.join).toHaveBeenCalledWith('org:org-1');
    expect(allowedSocket.emit).toHaveBeenCalledWith(
      'connection:ready',
      expect.objectContaining({ userId: 'user-1' }),
    );
  });
});
