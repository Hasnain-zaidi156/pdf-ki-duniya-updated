import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User } from './models.js';

// Serverless-friendly: reuse one connection across invocations of a warm function.
let cached = globalThis.__mongo || (globalThis.__mongo = { promise: null });

export function connectDB() {
  if (!cached.promise) {
    const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/pdf_library';
    if (!uri) throw new Error('MONGO_URI is not set');
    cached.promise = (async () => {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, bufferCommands: false });
      const email = (process.env.ADMIN_EMAIL || 'admin@library.com').toLowerCase();
      if (!(await User.findOne({ email }))) {
        await User.create({ email, password: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@12345', 10) });
        console.log('Admin account created:', email);
      }
    })().catch((e) => { cached.promise = null; throw e; }); // retry on next request if it failed
  }
  return cached.promise;
}
