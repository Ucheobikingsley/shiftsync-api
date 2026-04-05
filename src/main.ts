import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const origin = config.get<string>('CORS_ORIGIN') ?? 'http://localhost:5173';
  app.enableCors({ origin, credentials: true });
  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port);
}
bootstrap();
