import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import credentialProviders from '@aws-sdk/credential-providers';

const required = ['AMPLIFY_BACKEND_URL', 'PLATFORM_ADMIN_EMAIL', 'AWS_REGION'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing ${key}`);
const backendUrl = process.env.AMPLIFY_BACKEND_URL;
const email = process.env.PLATFORM_ADMIN_EMAIL.trim().toLowerCase();
const auth = createServerAdmin({ baseUrl: `${backendUrl}/auth` });
const matches = await auth.listUsers({ limit: 100, offset: 0, search: { field: 'email', value: email, operator: 'contains' } });
if (matches.error) throw new Error(matches.error.message);
const user = matches.data.users.find((candidate) => candidate.email?.toLowerCase() === email);
if (!user) throw new Error('The selected admin email is not an existing account in this environment.');
const service = createClient(backendUrl, { awsCredentialsProvider: credentialProviders.fromNodeProviderChain() });
const inserted = await service.from('platform_admins').upsert({ user_id: user.id }, { onConflict: 'user_id' });
if (inserted.error) throw new Error(inserted.error.message);
console.log('Platform administrator enabled for the selected email in this environment.');
