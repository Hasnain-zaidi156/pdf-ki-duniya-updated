import mongoose from 'mongoose';
const { Schema, model } = mongoose;
export const User = model('User', new Schema({
  name: { type: String, default: 'Admin' },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  role: { type: String, default: 'admin' },
}, { timestamps: true }));
export const Category = model('Category', new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  description: { type: String, default: '' },
}, { timestamps: true }));
export const Pdf = model('Pdf', new Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  author: { type: String, default: 'Unknown' },
  category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
  file: { type: String, required: true },
  thumbnail: { type: String, default: '' },
  size: { type: Number, default: 0 },
  views: { type: Number, default: 0 },
  downloads: { type: Number, default: 0 },
  visible: { type: Boolean, default: true },
}, { timestamps: true }));
