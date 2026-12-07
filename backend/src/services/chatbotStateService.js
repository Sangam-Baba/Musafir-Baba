/**
 * State Machine Service for Chatbot Flows
 * Handles multi-step conversations (Visa, Package, Lead capture).
 */

import ChatSession from "../models/ChatSession.js";
import { ContactEnquiry } from "../models/ContactInquiry.js";
import KnowledgeBase from "../models/KnowledgeBase.js";
import sendEmail from "./email.service.js";
import { thankYouEnquirySubmit } from "../utils/thankYouEnquirySubmit.js";
import { recommendPackages, parseRegion } from "./chatbotPackageRecommender.js";
import { formatVisitorLocation } from "../utils/visitorLocation.js";

// Define States
const STATES = {
  IDLE: "IDLE",
  // Visa Flow
  VISA_AWAITING_COUNTRY: "VISA_AWAITING_COUNTRY",
  VISA_AWAITING_TYPE: "VISA_AWAITING_TYPE",
  VISA_AWAITING_TOURIST_CONFIRM: "VISA_AWAITING_TOURIST_CONFIRM",
  VISA_AWAITING_DATES: "VISA_AWAITING_DATES",
  // Package Flow
  PKG_AWAITING_TRIP_TYPE: "PKG_AWAITING_TRIP_TYPE",
  PKG_AWAITING_DESTINATION_CHOICE: "PKG_AWAITING_DESTINATION_CHOICE",
  PKG_AWAITING_DESTINATION_NAME: "PKG_AWAITING_DESTINATION_NAME",
  PKG_AWAITING_SUGGESTION: "PKG_AWAITING_SUGGESTION",
  PKG_AWAITING_BUDGET: "PKG_AWAITING_BUDGET",
  PKG_AWAITING_DATES: "PKG_AWAITING_DATES",
  // Rental Flow
  RENTAL_AWAITING_TYPE: "RENTAL_AWAITING_TYPE",
  RENTAL_AWAITING_LOCATION: "RENTAL_AWAITING_LOCATION",
  RENTAL_AWAITING_DATE: "RENTAL_AWAITING_DATE",
  // Contact Flow
  CONTACT_AWAITING_NAME: "CONTACT_AWAITING_NAME",
  CONTACT_AWAITING_PHONE: "CONTACT_AWAITING_PHONE",
};

// --- Lead field validation -------------------------------------------------
const NOT_A_NAME = /\b(no|nope|not sure|no idea|don't know|dont know|nothing|hello|hi|hey|yes|ok|okay|test|visa|holiday|trip|package|rental|cancel|skip|later)\b/i;

// Returns the cleaned name, or null if it doesn't look like a real name
// (digits, symbols, keyboard mashes like "asdkjh", or chat phrases).
export const validateName = (raw) => {
  const name = String(raw || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 50) return null;
  // Letters (Latin incl. accents, Devanagari) with spaces . ' - only
  if (!/^[A-Za-zÀ-ɏऀ-ॿ][A-Za-zÀ-ɏऀ-ॿ .'-]*$/.test(name)) return null;
  if (name.split(" ").length > 5) return null;
  if (NOT_A_NAME.test(name)) return null;
  if (/(.)\1\1/i.test(name)) return null; // "aaa", "kkkk"
  const latin = name.replace(/[^A-Za-z]/g, "");
  if (latin.length >= 2) {
    if (!/[aeiouy]/i.test(latin)) return null; // "sdfg"
    if (/[^aeiouy\s.'-]{5,}/i.test(name)) return null; // "asdkjh" -> "sdkjh"
  }
  return name.replace(/\b\w/g, (c) => c.toUpperCase());
};

// Returns a normalised "+<country><number>" string, or null if invalid.
// Accepts e.g. "9876543210", "098765 43210", "+91 98765-43210",
// "91 9876543210", "+1 (234) 567-8900", "my number is 9876543210".
export const validatePhone = (raw) => {
  const match = String(raw || "").match(/\+?\d[\d\s\-().]{6,20}\d/);
  if (!match) return null;
  const hasPlus = match[0].trim().startsWith("+");
  const digits = match[0].replace(/\D/g, "");
  let e164 = null;

  if (!hasPlus && /^[6-9]\d{9}$/.test(digits)) e164 = `+91${digits}`;
  else if (!hasPlus && /^0[6-9]\d{9}$/.test(digits)) e164 = `+91${digits.slice(1)}`;
  else if (/^91[6-9]\d{9}$/.test(digits)) e164 = `+${digits}`;
  else if (hasPlus && /^[1-9]\d{7,14}$/.test(digits) && !digits.startsWith("91")) e164 = `+${digits}`;
  if (!e164) return null;

  const national = e164.startsWith("+91") ? e164.slice(3) : e164.slice(1);
  if (/^(\d)\1+$/.test(national)) return null; // 9999999999
  if ("01234567890123456789".includes(national) || "98765432109876543210".includes(national)) {
    // 1234567890-style sequences (9876543210 is a valid-looking test number
    // but real people don't have it)
    return null;
  }
  return e164;
};

const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const processState = async (session, message, entities, intent, meta = {}) => {
  let responseText = "";
  let quickReplies = [];
  let responseUrl = "";
  let isFlowComplete = false;

  const { currentState, context } = session;

  // Handle uncertain/negative intent during a flow gracefully
  const excludedUncertainStates = [
    STATES.VISA_AWAITING_TOURIST_CONFIRM,
    STATES.VISA_AWAITING_TYPE,
    STATES.PKG_AWAITING_DESTINATION_CHOICE,
    STATES.PKG_AWAITING_BUDGET,
    // "Flexible / Not decided" / "Not decided yet" are these steps' own quick
    // replies — a valid answer, not a reason to abandon the flow.
    STATES.PKG_AWAITING_DATES,
    STATES.VISA_AWAITING_DATES,
    STATES.RENTAL_AWAITING_DATE,
  ];

  if (intent === "UNCERTAIN" && !excludedUncertainStates.includes(currentState)) {
    if (currentState.startsWith("VISA_") || currentState.startsWith("PKG_") || currentState.startsWith("RENTAL_")) {
      // Keep what was collected so far (service, destination, …) so it's
      // included in the lead instead of being thrown away.
      session.currentState = STATES.CONTACT_AWAITING_NAME;
      session.markModified("context");
      await session.save();
      return {
        responseText: "No worries! Since you haven't decided yet, I can arrange a call with our travel experts to help you figure it out.\n\nMay I have your name?",
        quickReplies: [],
        responseUrl: "",
        isFlowComplete: false,
      };
    }
  }

  switch (currentState) {
    // --- VISA FLOW ---
    case STATES.VISA_AWAITING_COUNTRY:
      // "Other Country" quick reply isn't a country — ask for the name and
      // stay in this state, instead of saving "Other Country" as the
      // destination (which then also made the next answer the visa type).
      if (/^\s*other\s+country\s*$/i.test(message)) {
        responseText = "Sure! Please type the name of the country you need a visa for.";
        quickReplies = [];
        break;
      }
      context.destination = entities.destination || message;
      session.currentState = STATES.VISA_AWAITING_TYPE;
      responseText = `Got it!\n\nWhat type of visa do you need for ${context.destination}?`;
      quickReplies = ["Tourist Visa", "Business Visa", "Transit Visa", "Not sure — Help me decide"];
      break;

    case STATES.VISA_AWAITING_TYPE:
      context.purpose = message;
      if (message.toLowerCase().includes("not sure")) {
        session.currentState = STATES.VISA_AWAITING_TOURIST_CONFIRM;
        responseText = "For travel and holidays, a Tourist visa is usually the right one.\n\nShall I proceed with that?";
        quickReplies = ["Yes, proceed", "No, I need something else"];
      } else {
        session.currentState = STATES.VISA_AWAITING_DATES;
        responseText = "When are you planning to travel?\n\nThis helps me check if processing time works for your trip.";
        quickReplies = ["Within 2 weeks", "In 3–4 weeks", "In 1–2 months", "More than 2 months away", "Not decided yet"];
      }
      break;

    case STATES.VISA_AWAITING_TOURIST_CONFIRM:
      if (message.toLowerCase().includes("yes") || intent === "GREETING") {
        context.purpose = "Tourist Visa";
        session.currentState = STATES.VISA_AWAITING_DATES;
        responseText = "When are you planning to travel?\n\nThis helps me check if processing time works for your trip.";
        quickReplies = ["Within 2 weeks", "In 3–4 weeks", "In 1–2 months", "More than 2 months away", "Not decided yet"];
      } else {
        session.currentState = STATES.CONTACT_AWAITING_NAME;
        responseText = "No problem! To connect you with our visa experts to find the right visa, I just need your name.";
      }
      break;

    case STATES.VISA_AWAITING_DATES:
      context.travelDate = message;
      isFlowComplete = true;

      const visaSearch = await KnowledgeBase.find(
        { $text: { $search: `${context.destination} visa` }, category: "visa" },
        { score: { $meta: "textScore" } }
      ).sort({ score: { $meta: "textScore" } }).limit(1);

      if (visaSearch.length > 0) {
        const snippet = visaSearch[0].content.length > 150 ? visaSearch[0].content.substring(0, 150) + "..." : visaSearch[0].content;
        responseText = `Perfect. I found details for ${context.destination}:\n\n${snippet}\n\nWe handle the full application for you — no embassy visits needed.`;
        responseUrl = visaSearch[0].url;
      } else {
        responseText = `I have noted you need a ${context.purpose || "Tourist"} visa for ${context.destination} traveling ${context.travelDate}. Our agent will contact you with exact details.`;
      }
      // Continue straight into contact collection instead of leaving this as
      // an optional "Connect with team" click -- otherwise everything above
      // is captured nowhere if the user doesn't click it (see chatbot lead
      // notification gap investigation).
      responseText += "\n\nTo have our expert reach out, may I get your name?";
      session.currentState = STATES.CONTACT_AWAITING_NAME;
      quickReplies = [];
      break;

    // --- PACKAGE FLOW ---
    case STATES.PKG_AWAITING_TRIP_TYPE:
      context.tripType = message;
      session.currentState = STATES.PKG_AWAITING_DESTINATION_CHOICE;
      responseText = "Perfect! Do you have a destination in mind, or would you like me to suggest something?";
      quickReplies = ["I have a destination", "Suggest something"];
      break;

    case STATES.PKG_AWAITING_DESTINATION_CHOICE:
      const msgLower = message.toLowerCase();
      if (msgLower.includes("suggest") || intent === "UNCERTAIN" || msgLower === "no" || msgLower.includes("don't")) {
        session.currentState = STATES.PKG_AWAITING_SUGGESTION;
        responseText = "No problem!\n\nAre you thinking domestic — somewhere in India — or an international trip?";
        quickReplies = ["Within India", "International", "Open to both"];
      } else if (entities.destination || (!msgLower.includes("have a destination") && msgLower.length > 2)) {
        // User typed a destination directly (e.g. "Dubai") instead of clicking "I have a destination"
        context.destination = entities.destination || message;
        session.currentState = STATES.PKG_AWAITING_BUDGET;
        responseText = `Got it! ${context.destination} is a great choice.\n\nWhat's your approximate budget per person?`;
        quickReplies = ["Under ₹15,000", "₹15,000 – ₹30,000", "₹30,000 – ₹60,000", "Above ₹60,000", "Not sure yet"];
      } else {
        session.currentState = STATES.PKG_AWAITING_DESTINATION_NAME;
        responseText = "Which destination are you thinking of?\n\nYou can type it or pick a popular one below.";
        quickReplies = ["Kashmir", "Meghalaya", "Kerala", "Rajasthan", "Himachal", "Bali", "Dubai", "Europe"];
      }
      break;

    case STATES.PKG_AWAITING_SUGGESTION:
    case STATES.PKG_AWAITING_DESTINATION_NAME:
      // "Within India" / "International" / "Open to both" is a region, not a
      // destination — saving it as the destination made the final package
      // search look for "International" and return local packages.
      if (currentState === STATES.PKG_AWAITING_SUGGESTION && !entities.destination && parseRegion(message)) {
        context.region = message;
      } else {
        context.destination = entities.destination || message;
      }
      session.currentState = STATES.PKG_AWAITING_BUDGET;
      responseText = "Good to know!\n\nWhat's your approximate budget per person?";
      quickReplies = ["Under ₹15,000", "₹15,000 – ₹30,000", "₹30,000 – ₹60,000", "Above ₹60,000", "Not sure yet"];
      break;

    case STATES.PKG_AWAITING_BUDGET:
      context.budget = message;
      session.currentState = STATES.PKG_AWAITING_DATES;
      responseText = "When are you planning to travel?";
      quickReplies = ["This month", "Next month", "In 2–3 months", "Flexible / Not decided"];
      break;

    case STATES.PKG_AWAITING_DATES:
      context.travelDate = message;
      isFlowComplete = true;

      // Filtered on destination / region, trip type and budget (see
      // chatbotPackageRecommender.js).
      let rec = { picks: [], withinBudget: true };
      try {
        rec = await recommendPackages(context);
      } catch (err) {
        console.error("Chatbot package recommendation failed", err);
      }

      if (rec.picks.length > 0) {
        responseText = rec.withinBudget
          ? `Based on what you've told me, here are our top picks for you:\n\n`
          : `We don't have a ready package within your budget (${context.budget}) right now. Here are the closest options:\n\n`;
        rec.picks.forEach((pkg, index) => {
          const price = pkg.price ? ` — from ₹${pkg.price.toLocaleString("en-IN")}` : "";
          responseText += pkg.url
            ? `${index + 1}. ${pkg.title}${price}\n${pkg.url}\n\n`
            : `${index + 1}. ${pkg.title}${price}\n\n`;
        });
        responseText += rec.withinBudget
          ? `I can also connect you with our team to customise one of these for you.`
          : `Our team can also customise a trip to fit your budget.`;
      } else {
        responseText = `Awesome. I have noted your requirements for ${context.destination || "your trip"}. Our holiday experts will contact you with the best packages matching your budget.`;
      }
      // Continue straight into contact collection instead of leaving this as
      // an optional "Connect with team" click -- otherwise everything above
      // is captured nowhere if the user doesn't click it (see chatbot lead
      // notification gap investigation).
      responseText += "\n\nMay I get your name?";
      session.currentState = STATES.CONTACT_AWAITING_NAME;
      quickReplies = [];
      break;

    // --- RENTAL FLOW ---
    case STATES.RENTAL_AWAITING_TYPE:
      context.rentalType = message;
      session.currentState = STATES.RENTAL_AWAITING_LOCATION;
      responseText = "Got it!\n\nWhere do you need the car from? (e.g., Delhi, Mumbai, Airport)";
      break;

    case STATES.RENTAL_AWAITING_LOCATION:
      context.location = message;
      session.currentState = STATES.RENTAL_AWAITING_DATE;
      responseText = "Perfect! What date and for how many days?";
      quickReplies = ["Tomorrow", "This weekend", "Next week", "Not decided yet"];
      break;

    case STATES.RENTAL_AWAITING_DATE:
      context.date = message;
      isFlowComplete = true;

      responseText = `Thanks!\n\nLet me check availability for a ${context.rentalType} in ${context.location} based on those details. Our team will confirm pricing within 1–2 hours.`;
      // Continue straight into contact collection instead of leaving this as
      // an optional "Connect me now" click -- otherwise everything above is
      // captured nowhere if the user doesn't click it (see chatbot lead
      // notification gap investigation).
      responseText += "\n\nMay I get your name so they can reach you?";
      session.currentState = STATES.CONTACT_AWAITING_NAME;
      quickReplies = [];
      break;

    // --- CONTACT FLOW ---
    case STATES.CONTACT_AWAITING_NAME: {
      const validName = validateName(message);
      if (!validName) {
        responseText = "Please share your full name so our expert knows how to address you (letters only, e.g. Rahul Sharma).";
        quickReplies = [];
        break;
      }
      context.name = validName;
      session.currentState = STATES.CONTACT_AWAITING_PHONE;
      responseText = `Thanks ${context.name}!\n\nWhat is your WhatsApp number? Indian numbers can be 10 digits; for other countries please add the country code (e.g. +1 234 567 8900).`;
      quickReplies = [];
      break;
    }

    case STATES.CONTACT_AWAITING_PHONE: {
      const validPhone = validatePhone(message);
      if (!validPhone) {
        responseText = "That doesn't look like a valid number. Please enter your 10-digit mobile number (e.g. 98XXXXXXXX), or include the country code if you're outside India (e.g. +44 7XXX XXXXXX).";
        quickReplies = [];
        break;
      }

      context.phone = validPhone;
      if (meta.pageUrl) context.pageUrl = meta.pageUrl;
      session.currentState = STATES.IDLE;
      isFlowComplete = true;
      responseText = `Got it, ${context.name}!\n\nYour enquiry has been sent to our team. One of our travel experts will contact you on WhatsApp within 1–2 hours during business hours.\n\nIs there anything else I can help you with?`;
      quickReplies = ["I have another question", "Open WhatsApp directly"];
      
      // Save Lead
      try {
        let leadMessage = "Chatbot Enquiry\n";
        if (context.serviceType) {
          leadMessage += `Service: ${context.serviceType}\n`;
        } else {
          leadMessage += `Service: General Enquiry\n`;
        }
        if (context.tripType) leadMessage += `Trip Type: ${context.tripType}\n`;
        if (context.destination) leadMessage += `Destination: ${context.destination}\n`;
        if (context.region) leadMessage += `Region: ${context.region}\n`;
        if (context.rentalType) leadMessage += `Rental: ${context.rentalType}\n`;
        if (context.location) leadMessage += `Location: ${context.location}\n`;
        if (context.date) leadMessage += `Date: ${context.date}\n`;
        if (context.budget) leadMessage += `Budget: ${context.budget}\n`;
        if (context.travelDate) leadMessage += `Travel Dates: ${context.travelDate}\n`;
        if (context.query) leadMessage += `Question: ${context.query}\n`;
        if (context.pageUrl) leadMessage += `Page: ${context.pageUrl}\n`;

        // Same convention as the site's enquiry forms (source = page URL),
        // prefixed so chatbot leads stay identifiable in the admin list.
        const contact = await ContactEnquiry.create({
          name: context.name,
          phone: context.phone,
          message: leadMessage,
          source: context.pageUrl ? `Chatbot - ${context.pageUrl}` : "Chatbot",
          ipLocation: meta.ipLocation || undefined,
        });
        const ipLocationText = formatVisitorLocation(contact.ipLocation);

        // Send Email to Admin
        const subject = "New Contact Enquiry: " + context.name;
        const emailBody = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333333; line-height: 1.6;">
            <!-- Header -->
            <div style="text-align: center; padding: 40px 0 30px; border-bottom: 1px solid #eaeaea;">
              <img src="https://cdn.musafirbaba.com/images/logo.png" alt="MusafirBaba" style="max-width: 180px; height: auto;" />
            </div>
            
            <!-- Intro -->
            <div style="padding: 40px 20px 20px;">
              <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 5px; color: #111111;">New Website Enquiry</h2>
              <p style="font-size: 14px; color: #666666; margin: 0 0 30px;">A new contact request has been submitted from the Chatbot.</p>
              
              <!-- Details -->
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tbody>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; font-weight: 500; width: 120px; color: #888888;">Name</td>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; color: #111111;">${escapeHtml(contact.name) || "N/A"}</td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; font-weight: 500; color: #888888;">WhatsApp</td>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; color: #111111;">
                      ${escapeHtml(contact.phone) || "N/A"} 
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; font-weight: 500; color: #888888;">Source</td>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; color: #111111;">
                      Chatbot${context.pageUrl ? ` &middot; <a href="${escapeHtml(context.pageUrl)}" style="color: #FE5300; text-decoration: underline;">${escapeHtml(context.pageUrl)}</a>` : ""}
                    </td>
                  </tr>
                  ${ipLocationText ? `<tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; font-weight: 500; color: #888888;">Approx. location (from IP)</td>
                    <td style="padding: 12px 0; border-bottom: 1px solid #f2f2f2; color: #111111;">${escapeHtml(ipLocationText)}</td>
                  </tr>` : ""}
                </tbody>
              </table>
              
              <!-- Message -->
              <div style="margin-top: 30px;">
                <p style="font-size: 14px; font-weight: 500; color: #888888; margin-bottom: 10px;">Interests & Message</p>
                <div style="font-size: 14px; color: #111111; line-height: 1.8; background-color: #fafafa; padding: 20px; border-radius: 6px;">
                  ${escapeHtml(contact.message).replace(/\n/g, '<br/>')}
                </div>
              </div>
            </div>
          </div>
        `;
        // TEMPORARY: same care@musafirbaba.com delivery issue as the
        // contact-form notification (see contact.controller.js) — routing
        // here for now. Revert to "care@musafirbaba.com" once fixed.
        // Same 3-address backup list as contact.controller.js so a chatbot
        // lead is never missed if one inbox has a delivery issue.
        const primaryNotificationEmail =
          process.env.ADMIN_NOTIFICATION_EMAIL || "abhimars235@gmail.com";
        const backupNotificationEmails = [
          "abhi.task24@gmail.com",
          "musafirbaba365@gmail.com",
        ];
        const toEmail = Array.from(
          new Set([primaryNotificationEmail, ...backupNotificationEmails])
        );
        await sendEmail(toEmail, subject, emailBody);

      } catch (err) {
        console.error("Failed to save and send chatbot lead", err);
      }
      break;
    }

    default:
      session.currentState = STATES.IDLE;
      responseText = "I'm not sure how to handle that step.";
  }

  // Save session updates
  session.context = context;
  session.markModified("context");
  await session.save();

  return {
    responseText,
    quickReplies,
    responseUrl,
    isFlowComplete,
  };
};

export { STATES };
