import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { LocationsSeedService } from './locations-seed.service';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const exitCode = await app.get(LocationsSeedService).runCli();
    await app.close();
    process.exit(exitCode);
  } catch (err) {
    console.error(err);
    await app.close();
    process.exit(1);
  }
}

void main();
