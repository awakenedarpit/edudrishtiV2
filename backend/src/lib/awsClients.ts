import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { SESClient } from '@aws-sdk/client-ses';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';

const ddbClient = new DynamoDBClient({ region });

export const docClient = DynamoDBDocumentClient.from(ddbClient, {
  marshallOptions: {
    removeUndefinedValues: true,
    convertEmptyValues: false,
  },
});

export const cognitoClient = new CognitoIdentityProviderClient({ region });
export const s3Client = new S3Client({ region });
export const sesClient = new SESClient({ region });

export const ENV = {
  region,
  userPoolId: process.env.USER_POOL_ID || '',
  usersTable: process.env.USERS_TABLE || 'EduDrishtiUsers',
  academicsTable: process.env.ACADEMICS_TABLE || 'EduDrishtiAcademics',
  pyqsTable: process.env.PYQS_TABLE || 'EduDrishtiPYQs',
  resourcesTable: process.env.RESOURCES_TABLE || 'EduDrishtiResources',
  collaborationTable: process.env.COLLABORATION_TABLE || 'EduDrishtiCollaboration',
  auditTable: process.env.AUDIT_TABLE || 'EduDrishtiAuditLogs',
  documentsBucket: process.env.DOCUMENTS_BUCKET || '',
  sesSenderEmail: process.env.SES_SENDER_EMAIL || '',
  appLoginUrl: process.env.APP_LOGIN_URL || '',
  allowedOrigin: process.env.ALLOWED_ORIGIN || '*',
};
