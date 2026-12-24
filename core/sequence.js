const { mongoose } = require('./mongodb');

// Keep the collection, key order and last-issued count used by mongoose-auto-increment.
const schema = new mongoose.Schema({
  model: { type: String, required: true },
  field: { type: String, required: true },
  count: { type: Number, required: true }
}, { collection: 'identitycounters' });
schema.index({ field: 1, model: 1 }, { unique: true });
const Counter = mongoose.model('IdentityCounter', schema);

exports.plugin = function (target, { model, field, startAt, incrementBy }) {
  if (field !== 'id' || startAt !== 1 || incrementBy !== 1) {
    throw new Error('Unsupported sequence configuration');
  }
  target.add({ [field]: { type: Number, unique: true } });
  target.pre('save', async function () {
    if (!this.isNew) return;
    await Counter.init();
    const key = { model, field };
    const supplied = this.get(field);
    const change = supplied == null ? { $inc: { count: 1 } } : { $max: { count: supplied } };
    const counter = await Counter.findOneAndUpdate(key, change, {
      upsert: true, returnDocument: 'after', setDefaultsOnInsert: false
    });
    if (supplied == null) this.set(field, counter.count);
  });
};
