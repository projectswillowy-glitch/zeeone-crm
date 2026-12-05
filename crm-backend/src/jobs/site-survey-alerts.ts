import { PrismaClient } from '@prisma/client';
import { config } from '../config/env.js';
import { SiteSurveyAlertRepository } from '../modules/site-survey-alerts/site-survey-alerts.repository.js';
import { SiteSurveyAlertService } from '../modules/site-survey-alerts/site-survey-alerts.service.js';

async function runSiteSurveyAlerts(): Promise<void> {
  if (!config.databaseUrl) {
    throw new Error('Database connection is not configured');
  }

  const database = new PrismaClient({
    datasources: { db: { url: config.databaseUrl } },
    log: [],
  });

  try {
    const repository = new SiteSurveyAlertRepository(database);
    const service = new SiteSurveyAlertService(repository);
    const result = await service.processAlerts();
    console.info('Site survey alert check completed', result);
  } finally {
    await database.$disconnect();
  }
}

try {
  await runSiteSurveyAlerts();
} catch {
  // Connection errors may contain credentials, so do not print the raw error.
  console.error('Site survey alert worker failed. Check the database connection and applied migrations.');
  process.exitCode = 1;
}
