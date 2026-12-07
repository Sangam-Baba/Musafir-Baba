import mongoose from "mongoose";

const contactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String },
    phone: { type: String, required: true },
    date: { type: Date },
    departureCity: { type: String },
    people: { type: String },
    whatsapp: { type: Boolean },
    message: { type: String },
    policy: { type: Boolean },
    source: { type: String },
    state: { type: String },
    city: { type: String },
    // Approximate location worked out from the visitor's IP on the server
    // (utils/visitorLocation.js) — never taken from the request body.
    ipLocation: {
      type: new mongoose.Schema(
        { city: String, region: String, country: String, lat: Number, lng: Number, source: String },
        { _id: false }
      ),
      default: undefined,
    },
  },
  { timestamps: true }
);

export const ContactEnquiry = mongoose.model("ContactEnquiry", contactSchema);
