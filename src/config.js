'use strict';
const path = require('node:path');

const env = process.env;

module.exports = {
  port: Number(env.PORT) || 3000,
  dbFile: env.DB_FILE || path.join(__dirname, '..', 'data', 'passport.db'),
  production: env.NODE_ENV === 'production',
  // Set to true only when running behind a reverse proxy that sets X-Forwarded-For.
  trustProxy: env.TRUST_PROXY === 'true',
  timeZone: 'Africa/Gaborone',

  // Booking rules
  bookingWindowDays: Number(env.BOOKING_WINDOW_DAYS) || 60,
  slotCapacity: Number(env.SLOT_CAPACITY) || 5,
  timeSlots: ['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00'],

  // Days an approved applicant has to visit the office and complete the application.
  defaultCompletionDays: Number(env.DEFAULT_COMPLETION_DAYS) || 14,
  maxCompletionDays: 90,

  offices: [
    'Gaborone',
    'Francistown',
    'Maun',
    'Serowe',
    'Palapye',
    'Mahalapye',
    'Lobatse',
    'Kanye',
    'Molepolole',
    'Selebi-Phikwe',
    'Kasane',
    'Ghanzi',
  ],

  /**
   * Services offered. renewalWindowMonths = how long before expiry a renewal may be booked
   * (already-expired documents can always be renewed). minAge = minimum applicant age.
   * Confirm these values against current departmental rules before going live.
   */
  documentTypes: {
    passport: {
      label: 'Passport',
      refPrefix: 'BWP',
      minAge: 0,
      renewalWindowMonths: Number(env.PASSPORT_RENEWAL_WINDOW_MONTHS) || 12,
      applicationTypes: {
        new: 'New passport (first time)',
        renewal: 'Renewal (expired or expiring)',
        replacement_lost: 'Replacement (lost or stolen)',
        replacement_damaged: 'Replacement (damaged)',
        pages_full: 'Replacement (pages full)',
      },
    },
    omang: {
      label: 'Omang (National Identity Card)',
      refPrefix: 'BWO',
      minAge: 16,
      renewalWindowMonths: Number(env.OMANG_RENEWAL_WINDOW_MONTHS) || 6,
      applicationTypes: {
        new: 'First Omang (age 16 and over)',
        renewal: 'Renewal (expired or expiring)',
        replacement_lost: 'Replacement (lost or stolen)',
        replacement_damaged: 'Replacement (damaged)',
      },
    },
  },

  /** Documents the applicant must bring, by service and application type (codes are translated in src/i18n.js). */
  requirements: {
    passport: {
      new: ['omang'],
      renewal: ['omang', 'current_passport'],
      replacement_lost: ['omang', 'police_report'],
      replacement_damaged: ['omang', 'damaged_passport'],
      pages_full: ['omang', 'current_passport'],
    },
    omang: {
      new: ['birth_certificate'],
      renewal: ['current_omang'],
      replacement_lost: ['birth_certificate', 'police_report'],
      replacement_damaged: ['damaged_omang'],
    },
  },

  /** Languages offered to applicants. SMS messages are sent in the language used to book. */
  languages: { en: 'English', tn: 'Setswana' },

  // Renewals whose document expires within this many days are flagged as urgent for officers.
  urgentRenewalDays: 30,

  declineReasons: [
    'Omang details could not be verified',
    'Duplicate booking',
    'Incomplete or incorrect information',
    'Office unavailable on the selected date',
    'Applicant must first resolve an outstanding matter with the department',
  ],

  session: {
    cookieName: 'bw_session',
    hours: Number(env.SESSION_HOURS) || 8,
  },

  sms: {
    // 'console' logs messages instead of sending them (development).
    // 'twilio' sends real SMS - set the TWILIO_* variables.
    provider: (env.SMS_PROVIDER || 'console').toLowerCase(),
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID,
      authToken: env.TWILIO_AUTH_TOKEN,
      from: env.TWILIO_FROM,
    },
    publicUrl: env.PUBLIC_URL || 'http://localhost:3000',
  },
};
