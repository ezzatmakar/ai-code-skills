// The third-party SDK catalog for the surface mapper.
//
// Each entry names the packages that identify a service in npm, Composer and
// pub (Dart), plus the PHP namespaces and host names that give it away in
// code. A package pattern ending in "*" matches any package with that prefix.
// Matching is by name only; a hit is a lead for the agent to read, not proof
// that the service is called on a hot path.

export const SDKS = [
  // payments
  { id: "stripe", label: "Stripe", category: "payment",
    npm: ["stripe", "@stripe/*"], composer: ["stripe/*", "laravel/cashier"], pub: ["flutter_stripe", "stripe_*"],
    php: ["Stripe\\", "Laravel\\Cashier\\"], hosts: ["api.stripe.com"] },
  { id: "paypal", label: "PayPal", category: "payment",
    npm: ["@paypal/*", "paypal-rest-sdk"], composer: ["paypal/*", "srmklive/paypal"], pub: ["flutter_paypal*"],
    php: ["PayPal\\", "PayPalCheckoutSdk\\", "Srmklive\\PayPal\\"], hosts: ["api.paypal.com", "api-m.paypal.com"] },
  { id: "paymob", label: "Paymob", category: "payment",
    npm: ["paymob*"], composer: ["*paymob*"], pub: ["paymob*"], php: ["Paymob\\"], hosts: ["paymob.com"] },
  { id: "tap", label: "Tap Payments", category: "payment",
    npm: ["@tap-payments/*", "tap-payments*"], composer: ["*tap-payment*"], pub: ["go_sell_sdk_flutter", "tap_*"],
    php: ["Tap\\"], hosts: ["api.tap.company"] },
  { id: "checkout", label: "Checkout.com", category: "payment",
    npm: ["checkout-sdk-node", "@checkout.com/*", "frames-react"], composer: ["checkout/*"], pub: ["checkout_*", "frames"],
    php: ["Checkout\\"], hosts: ["api.checkout.com"] },
  // SMS and voice
  { id: "twilio", label: "Twilio", category: "sms",
    npm: ["twilio"], composer: ["twilio/*"], pub: ["twilio*"], php: ["Twilio\\"], hosts: ["api.twilio.com"] },
  { id: "vonage", label: "Vonage (Nexmo)", category: "sms",
    npm: ["@vonage/*", "nexmo"], composer: ["vonage/*", "nexmo/*", "laravel/vonage-notification-channel"], pub: ["vonage*"],
    php: ["Vonage\\", "Nexmo\\"], hosts: ["rest.nexmo.com", "api.nexmo.com"] },
  // email
  { id: "sendgrid", label: "SendGrid", category: "email",
    npm: ["@sendgrid/*"], composer: ["sendgrid/*"], pub: ["sendgrid*"], php: ["SendGrid\\"], hosts: ["api.sendgrid.com"] },
  { id: "mailgun", label: "Mailgun", category: "email",
    npm: ["mailgun.js", "mailgun-js"], composer: ["mailgun/*", "symfony/mailgun-mailer"], pub: ["mailgun*"],
    php: ["Mailgun\\"], hosts: ["api.mailgun.net"] },
  { id: "postmark", label: "Postmark", category: "email",
    npm: ["postmark"], composer: ["wildbit/postmark-php", "symfony/postmark-mailer"], pub: [], php: ["Postmark\\"], hosts: ["api.postmarkapp.com"] },
  { id: "resend", label: "Resend", category: "email",
    npm: ["resend"], composer: ["resend/*"], pub: ["resend*"], php: ["Resend\\"], hosts: ["api.resend.com"] },
  // storage and media
  { id: "aws-s3", label: "AWS SDK / S3", category: "storage",
    npm: ["aws-sdk", "@aws-sdk/*"], composer: ["aws/aws-sdk-php*", "league/flysystem-aws-s3-v3"], pub: ["aws_*", "amplify_*"],
    php: ["Aws\\"], hosts: ["amazonaws.com"] },
  { id: "cloudinary", label: "Cloudinary", category: "storage",
    npm: ["cloudinary", "next-cloudinary", "@cloudinary/*"], composer: ["cloudinary/*", "cloudinary-labs/*"], pub: ["cloudinary*"],
    php: ["Cloudinary\\"], hosts: ["api.cloudinary.com"] },
  // maps
  { id: "google-maps", label: "Google Maps", category: "maps",
    npm: ["@googlemaps/*", "@react-google-maps/*", "google-maps-react", "@vis.gl/react-google-maps"], composer: ["googlemaps/*"],
    pub: ["google_maps_*", "google_place*"], php: [], hosts: ["maps.googleapis.com"] },
  { id: "mapbox", label: "Mapbox", category: "maps",
    npm: ["mapbox-gl", "@mapbox/*", "react-map-gl"], composer: [], pub: ["mapbox_*"], php: [], hosts: ["api.mapbox.com"] },
  // AI
  { id: "openai", label: "OpenAI", category: "ai",
    npm: ["openai", "@ai-sdk/openai"], composer: ["openai-php/*"], pub: ["dart_openai"], php: ["OpenAI\\"], hosts: ["api.openai.com"] },
  { id: "anthropic", label: "Anthropic", category: "ai",
    npm: ["@anthropic-ai/*", "@ai-sdk/anthropic"], composer: ["anthropic-ai/*"], pub: ["anthropic*"], php: ["Anthropic\\"], hosts: ["api.anthropic.com"] },
  // push and realtime
  { id: "firebase-messaging", label: "Firebase Cloud Messaging", category: "push",
    npm: ["firebase-admin", "firebase"], composer: ["kreait/*"], pub: ["firebase_messaging"], php: ["Kreait\\Firebase\\"],
    hosts: ["fcm.googleapis.com"] },
  { id: "onesignal", label: "OneSignal", category: "push",
    npm: ["onesignal-node", "react-onesignal", "@onesignal/*"], composer: ["berkayk/onesignal-laravel", "norkunas/onesignal-php-api"],
    pub: ["onesignal_flutter"], php: ["OneSignal\\", "Berkayk\\OneSignal\\"], hosts: ["onesignal.com"] },
  { id: "pusher", label: "Pusher", category: "realtime",
    npm: ["pusher", "pusher-js", "laravel-echo"], composer: ["pusher/*"], pub: ["pusher_*"], php: ["Pusher\\"], hosts: ["pusher.com"] },
  // search
  { id: "algolia", label: "Algolia", category: "search",
    npm: ["algoliasearch", "react-instantsearch*", "instantsearch.js"], composer: ["algolia/*"], pub: ["algolia*"],
    php: ["Algolia\\"], hosts: ["algolia.net"] },
  // monitoring
  { id: "sentry", label: "Sentry", category: "monitoring",
    npm: ["@sentry/*"], composer: ["sentry/*"], pub: ["sentry_flutter", "sentry"], php: ["Sentry\\"], hosts: ["sentry.io"] },
];

function globToRegExp(glob) {
  const esc = glob.replace(/[.+?^${}()|[\]\\/]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${esc}$`);
}

const compiled = SDKS.map((sdk) => ({
  sdk,
  npm: sdk.npm.map(globToRegExp),
  composer: sdk.composer.map(globToRegExp),
  pub: sdk.pub.map(globToRegExp),
}));

// Returns the SDK a package belongs to, or null. `ecosystem` is npm, composer or pub.
export function sdkForPackage(name, ecosystem) {
  // Strip a subpath: "firebase/messaging" -> "firebase", "@aws-sdk/client-s3/x" -> "@aws-sdk/client-s3".
  let pkg = String(name);
  if (ecosystem === "npm") {
    const parts = pkg.split("/");
    pkg = pkg.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  }
  for (const c of compiled) if (c[ecosystem].some((re) => re.test(pkg))) return c.sdk;
  return null;
}

// Returns the SDK a PHP namespace belongs to, or null.
export function sdkForNamespace(ns) {
  const n = String(ns).replace(/^\\/, "");
  for (const sdk of SDKS) if (sdk.php.some((p) => n.startsWith(p) || `${n}\\` === p)) return sdk;
  return null;
}

// Returns the SDK whose API host appears in a URL, or null.
export function sdkForUrl(url) {
  let host = "";
  try { host = new URL(url).hostname; } catch { return null; }
  for (const sdk of SDKS) if (sdk.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return sdk;
  return null;
}
