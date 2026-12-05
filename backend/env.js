// Loads backend/.env for local runs. On Vercel the variables come from the dashboard, so a missing file is fine.
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '.env') });
