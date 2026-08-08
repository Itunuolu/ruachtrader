import type { StringValue } from 'ms';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './jwt.strategy.js';

const accessSecret = process.env['JWT_ACCESS_SECRET'];
if (!accessSecret) {
  throw new Error('JWT_ACCESS_SECRET is required');
}

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      global: true,
      secret: accessSecret,
      signOptions: { expiresIn: (process.env['JWT_ACCESS_EXPIRY'] ?? '15m') as StringValue },
    }),
  ],
  providers: [JwtStrategy],
  exports: [JwtModule, PassportModule],
})
export class AuthModule {}
