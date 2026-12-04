import { ArrowLeft, Mail, MessageCircle, ShieldCheck, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useI18n, type Lang } from '../lib/i18n'
import { SUPPORT_EMAIL, SUPPORT_WHATSAPP, SUPPORT_WHATSAPP_DISPLAY, supportMailto } from '../lib/support'

/**
 * Privacy, terms and the public account-deletion page.
 *
 * These pages are readable without signing in: a person deciding whether to
 * install the app should be able to check them first, and Google Play requires
 * a public privacy-policy URL and a public deletion route. The copy lives here
 * in both languages rather than in the main dictionary: it is long-form legal
 * text, not UI labels.
 */

interface Section {
  heading: string
  body: string[]
}

const privacy: Record<Lang, Section[]> = {
  en: [
    {
      heading: 'Who we are',
      body: [
        'MessGuild is a mess-accounting app operated from Bangladesh. For any privacy question, or to ask for a copy or deletion of your data, email ' +
          SUPPORT_EMAIL +
          ' or message ' +
          SUPPORT_WHATSAPP_DISPLAY +
          ' on WhatsApp.',
        'This policy was last updated on 29 November 2026. If a change materially affects what we collect or who can see it, we will tell you inside the app before it takes effect.',
      ],
    },
    {
      heading: 'What we collect',
      body: [
        'Sign-in identity: your Google account ID or email address, and the name and photo those services return. You can change the name and photo shown to a mess at any time.',
        'Mess records you or your mess-mates enter: meals, bazar expenses and receipts, utilities, deposits, settlement requests, duty rosters, polls, votes, game results and chat messages.',
        'Payment evidence you choose to upload, such as a bKash screenshot. It is stored in a private bucket and opened only through short-lived signed links for members of that mess.',
        'Device data needed for notifications: a Web Push endpoint and its two keys, plus a user-agent string. Nothing is sent while you keep notifications off.',
        'Crash reports: error message, stack trace, route, app version, user agent, and the account and mess IDs if you were signed in. The app does not record what you typed in a form, your tokens or your local storage.',
      ],
    },
    {
      heading: 'Why we use it',
      body: [
        'To keep the shared book correct, show every member the same numbers, send the reminders you asked for, let admins moderate their own mess, and fix crashes. That is the whole purpose; we do not build advertising profiles.',
        'We do not sell personal data, and the app loads no third-party analytics or advertising network.',
      ],
    },
    {
      heading: 'Who processes it',
      body: [
        'Supabase hosts the database, sign-in and private file bucket. Cloudflare serves the web app. Google provides Google Sign-In and the web fonts. Each processor handles data on our instructions and under its own security terms.',
        'Within the app, Row-Level Security keeps each mess separate: a member of one mess cannot read another mess’s records. Mess admins can read their own mess’s records and moderation reports. Platform support can read error logs and mess totals to help you.',
      ],
    },
    {
      heading: 'How long we keep it',
      body: [
        'A closed month is permanent by design: it keeps its figures so a settlement can never silently rewrite history. Chat keeps the latest 100 messages per mess. Leaving a mess removes your access but does not delete the months you were part of.',
        'Crash reports are kept only as long as needed to fix the problem and are cleared by support. Push subscriptions are deleted when you turn notifications off, sign out of that device, or delete your account.',
      ],
    },
    {
      heading: 'Deleting your account',
      body: [
        'Open the app, tap your avatar, then Delete account. You can also use the public page at /delete-account without signing in.',
        'Deletion leaves every mess, anonymises your profile (name, email, photo and frames), clears your blocks and ends your session. Settled months keep their amounts without your name. We remove the remaining sign-in identity within 30 days; email ' +
          SUPPORT_EMAIL +
          ' if you need it confirmed sooner.',
      ],
    },
    {
      heading: 'Children and security',
      body: [
        'MessGuild is for people aged 13 and over and is not directed to children. We do not knowingly collect data from a child under 13; contact us and we will delete it.',
        'Traffic is encrypted in transit, the database enforces per-mess access rules, and payment screenshots live in a private bucket. No service can promise perfect security, so keep your sign-in account protected and export anything you cannot afford to lose.',
      ],
    },
    {
      heading: 'Your choices',
      body: [
        'You can correct your account name, your name in each mess and your photo from the account sheet. You can export the mess as JSON and a month statement as CSV or PDF from Mess Hub → Settings.',
        'You can report a message, block its author, turn notifications off, or delete your account without asking a mess admin. For anything else, use the contact details above.',
      ],
    },
  ],
  bn: [
    {
      heading: 'আমরা কারা',
      body: [
        'মেসগিল্ড বাংলাদেশ থেকে পরিচালিত একটি মেস-হিসাব অ্যাপ। গোপনীয়তা নিয়ে কোনো প্রশ্ন, বা আপনার তথ্যের কপি বা মুছে ফেলার অনুরোধ জানাতে ' +
          SUPPORT_EMAIL +
          ' এ ইমেইল করুন বা হোয়াটসঅ্যাপে ' +
          SUPPORT_WHATSAPP_DISPLAY +
          ' নম্বরে লিখুন।',
        'এই নীতিটি সর্বশেষ হালনাগাদ ২৯ নভেম্বর ২০২৬। ভবিষ্যতে আমরা কী তথ্য নিই বা কে দেখতে পারে — তাতে বড় পরিবর্তন হলে কার্যকর হওয়ার আগে অ্যাপের ভেতরেই জানানো হবে।',
      ],
    },
    {
      heading: 'আমরা কী তথ্য নিই',
      body: [
        'সাইন-ইন পরিচয়: আপনার গুগল অ্যাকাউন্ট আইডি বা ইমেইল, এবং সেই পরিষেবা যে নাম ও ছবি দেয়। মেসে দেখানো নাম ও ছবি আপনি যেকোনো সময় বদলাতে পারেন।',
        'আপনি বা আপনার মেসের সদস্যরা যে হিসাব লেখেন: মিল, বাজার ও রসিদ, ইউটিলিটি, জমা, নিষ্পত্তির অনুরোধ, ডিউটি রোস্টার, ভোট, গেমের ফল ও চ্যাট বার্তা।',
        'আপনি যে পেমেন্টের প্রমাণ আপলোড করেন, যেমন বিকাশের স্ক্রিনশট। এটি ব্যক্তিগত বাকেটে থাকে এবং শুধু সেই মেসের সদস্যদের জন্য স্বল্পমেয়াদি সাইন করা লিংকে খোলে।',
        'নোটিফিকেশনের জন্য ডিভাইস তথ্য: একটি Web Push endpoint ও তার দুটি কী, এবং user-agent। নোটিফিকেশন বন্ধ রাখলে কিছুই পাঠানো হয় না।',
        'ত্রুটির রিপোর্ট: error message, stack trace, রুট, অ্যাপ সংস্করণ, user agent, এবং সাইন ইন থাকলে অ্যাকাউন্ট ও মেস আইডি। ফর্মে আপনি কী লিখেছেন, টোকেন বা লোকাল স্টোরেজ আমরা লিখি না।',
      ],
    },
    {
      heading: 'কেন ব্যবহার করি',
      body: [
        'শেয়ার করা খাতা ঠিক রাখতে, সবাইকে একই সংখ্যা দেখাতে, আপনি চাওয়া রিমাইন্ডার পাঠাতে, অ্যাডমিনকে নিজের মেস মডারেট করতে দিতে এবং ত্রুটি সারাতে। এর বাইরে কোনো উদ্দেশ্য নেই; বিজ্ঞাপনের প্রোফাইল বানাই না।',
        'আমরা ব্যক্তিগত তথ্য বিক্রি করি না, আর অ্যাপে কোনো তৃতীয় পক্ষের অ্যানালিটিক্স বা বিজ্ঞাপন নেটওয়ার্ক নেই।',
      ],
    },
    {
      heading: 'কে প্রক্রিয়া করে',
      body: [
        'Supabase ডেটাবেস, সাইন-ইন ও ব্যক্তিগত ফাইল বাকেট চালায়। Cloudflare ওয়েব অ্যাপ পরিবেশন করে। Google গুগল সাইন-ইন ও ওয়েব ফন্ট দেয়। প্রতিটি প্রসেসর আমাদের নির্দেশে এবং নিজের নিরাপত্তা শর্তে তথ্য হ্যান্ডেল করে।',
        'অ্যাপের ভেতরে Row-Level Security প্রতিটি মেস আলাদা রাখে: এক মেসের সদস্য অন্য মেসের রেকর্ড পড়তে পারেন না। মেস অ্যাডমিন নিজের মেসের রেকর্ড ও মডারেশন রিপোর্ট দেখতে পারেন। প্ল্যাটফর্ম সাপোর্ট সহায়তার জন্য error log ও মেসের সারসংক্ষেপ দেখতে পারে।',
      ],
    },
    {
      heading: 'কতদিন রাখি',
      body: [
        'বন্ধ মাস ইচ্ছাকৃতভাবে স্থায়ী: সংখ্যা ধরে রাখে, যাতে নিষ্পত্তি কখনো ইতিহাস নীরবে বদলে দিতে না পারে। চ্যাটে প্রতি মেসে সর্বশেষ ১০০টি বার্তা থাকে। মেস ছাড়লে আপনার অ্যাক্সেস যায়, কিন্তু আপনি যে মাসগুলোর অংশ ছিলেন সেগুলো মুছে যায় না।',
        'ত্রুটির রিপোর্ট সমস্যা সারাতে যতদিন দরকার ততদিন থাকে এবং সাপোর্ট মুছে দেয়। নোটিফিকেশন বন্ধ করলে, ওই ডিভাইস থেকে সাইন আউট করলে বা অ্যাকাউন্ট মুছলে push subscription মুছে যায়।',
      ],
    },
    {
      heading: 'অ্যাকাউন্ট মোছা',
      body: [
        'অ্যাপ খুলে আপনার অ্যাভাটারে ট্যাপ করুন, তারপর Delete account। সাইন ইন না করেও /delete-account পাবলিক পাতাটি ব্যবহার করতে পারেন।',
        'মুছলে সব মেস ছেড়ে যাবে, প্রোফাইল (নাম, ইমেইল, ছবি ও ফ্রেম) নাম-ছাড়া হবে, ব্লক তালিকা মুছবে এবং সেশন শেষ হবে। বন্ধ মাসের টাকার অঙ্ক থাকে, নাম থাকে না। বাকি সাইন-ইন পরিচয় ৩০ দিনের মধ্যে সরানো হয়; আগে নিশ্চিত করতে চাইলে ' +
          SUPPORT_EMAIL +
          ' এ ইমেইল করুন।',
      ],
    },
    {
      heading: 'শিশু ও নিরাপত্তা',
      body: [
        'মেসগিল্ড ১৩ বছর বা তার বেশি বয়সীদের জন্য, শিশুদের লক্ষ্য করে নয়। ১৩ বছরের কম বয়সীর তথ্য আমরা জেনে নিই না; জানালে মুছে দেওয়া হবে।',
        'ট্রাফিক পরিবহনে এনক্রিপ্টেড, ডেটাবেসে প্রতি মেসের অ্যাক্সেস নিয়ম আছে, আর পেমেন্টের স্ক্রিনশট ব্যক্তিগত বাকেটে থাকে। কোনো পরিষেবাই নিখুঁত নিরাপত্তার প্রতিশ্রুতি দিতে পারে না, তাই সাইন-ইন অ্যাকাউন্ট সুরক্ষিত রাখুন এবং যা হারানো চলবে না তা এক্সপোর্ট করে রাখুন।',
      ],
    },
    {
      heading: 'আপনার পছন্দ',
      body: [
        'অ্যাকাউন্টের নাম, প্রতি মেসের নাম ও ছবি অ্যাকাউন্ট শিট থেকে বদলাতে পারেন। মেস হাব → সেটিংস থেকে পুরো মেস JSON এবং মাসের বিবরণ CSV বা PDF হিসেবে নামাতে পারেন।',
        'যেকোনো বার্তা রিপোর্ট করতে, লেখককে ব্লক করতে, নোটিফিকেশন বন্ধ করতে বা মেস অ্যাডমিনের অনুমতি ছাড়াই অ্যাকাউন্ট মুছতে পারেন। অন্য কিছু হলে উপরের যোগাযোগ ব্যবহার করুন।',
      ],
    },
  ],
}

const terms: Record<Lang, Section[]> = {
  en: [
    {
      heading: 'The service',
      body: [
        'MessGuild keeps the books for a shared mess: meals, bazar, utilities, deposits and month-end settlement, plus duty rosters, polls and optional games. It is a record-keeping tool, not a bank, lender or payment processor.',
        'Money moves between you and your mess-mates directly (cash, bKash, Nagad or bank). The app records what you tell it and never holds or transfers funds.',
      ],
    },
    {
      heading: 'Your account',
      body: [
        'You must be 13 or older, give accurate information, and keep your Google or email account secure. One account can be in one mess at a time for now.',
        'You are responsible for what you enter. A manager approves bazar and payments; a member can request a correction, but a closed month is not silently rewritten.',
      ],
    },
    {
      heading: 'Mess rules',
      body: [
        'Joining with an invite code may need an admin’s approval. Leaving and removing a member follow the mess’s own request and vote rules. You must keep at least one admin in a mess.',
        'The app does not decide who is right in a dispute between members. It records the evidence and the votes; the people in the mess remain responsible for their own money.',
      ],
    },
    {
      heading: 'Acceptable use and user content',
      body: [
        'Do not post unlawful content, threaten or harass a messmate, impersonate someone, spam, or try to read another mess’s data. Chat, display names, photos, guild names, polls and bazar text are user content, and you are responsible for what you post.',
        'Every message can be reported to the mess admins, and its author can be blocked. Admins can remove reported messages. We may suspend an account that abuses the service, and we keep a record of moderation decisions.',
        'You give MessGuild permission to store and show your content to the members of your mess so the service can work. You keep ownership of it.',
      ],
    },
    {
      heading: 'MessGuild Pro',
      body: [
        'The core app is free: every member, every past month and every export. Pro is an optional extra for the whole mess and is free during launch.',
        'Nothing is sold inside the app while there is no payment gateway. Requesting early access only records your interest; it creates no payment obligation and no subscription. If paid plans arrive, existing early-access messes will be told before anything changes, and the Android app will use Google Play Billing where the policy requires it.',
        'Pro unlocks premium avatar frames and priority setup help. It never changes the books, and letting it lapse never hides your history.',
      ],
    },
    {
      heading: 'Availability and liability',
      body: [
        'The app is provided as-is. We work to keep it online and correct, but no service can promise that a phone, a browser, a network or a hosting provider never fails. Export anything you cannot afford to lose.',
        'To the extent the law allows, MessGuild is not liable for indirect or consequential loss, or for money that members owe each other. Nothing here limits rights that cannot be limited under Bangladeshi law.',
      ],
    },
    {
      heading: 'Ending use',
      body: [
        'You can leave a mess or delete your account at any time from the app. Deleting anonymises your profile and leaves every mess; settled months keep their amounts without your name.',
        'We may suspend or end access for a serious or repeated breach of these terms. If we do, you can still ask for an export of the records you are entitled to see.',
      ],
    },
    {
      heading: 'Governing law and contact',
      body: [
        'These terms are governed by the laws of Bangladesh. Questions about them go to ' + SUPPORT_EMAIL + ' or ' + SUPPORT_WHATSAPP_DISPLAY + ' on WhatsApp.',
        'This page was last updated on 29 November 2026.',
      ],
    },
  ],
  bn: [
    {
      heading: 'পরিষেবা',
      body: [
        'মেসগিল্ড একটি শেয়ার করা মেসের হিসাব রাখে: মিল, বাজার, ইউটিলিটি, জমা ও মাস শেষের নিষ্পত্তি, সাথে ডিউটি রোস্টার, ভোট ও ঐচ্ছিক গেম। এটি হিসাব রাখার যন্ত্র, ব্যাংক, ঋণদাতা বা পেমেন্ট প্রসেসর নয়।',
        'টাকা আপনার ও আপনার মেসের সদস্যদের মধ্যে সরাসরি চলে (নগদ, বিকাশ, নগদ বা ব্যাংক)। অ্যাপ শুধু আপনি যা জানান তা লিখে রাখে; টাকা ধরে বা পাঠায় না।',
      ],
    },
    {
      heading: 'আপনার অ্যাকাউন্ট',
      body: [
        'আপনার বয়স ১৩ বছর বা বেশি হতে হবে, সঠিক তথ্য দিতে হবে এবং গুগল বা ইমেইল অ্যাকাউন্ট সুরক্ষিত রাখতে হবে। এখন এক অ্যাকাউন্ট একসাথে একটিমাত্র মেসে থাকতে পারে।',
        'আপনি যা লেখেন তার দায় আপনার। ম্যানেজার বাজার ও পেমেন্ট অনুমোদন করেন; সদস্য সংশোধনের অনুরোধ করতে পারেন, কিন্তু বন্ধ মাস নীরবে বদলানো হয় না।',
      ],
    },
    {
      heading: 'মেসের নিয়ম',
      body: [
        'ইনভাইট কোড দিয়ে যোগ দিতে অ্যাডমিনের অনুমোদন লাগতে পারে। মেস ছাড়া ও সদস্য সরানোর নিয়ম মেসের নিজের অনুরোধ ও ভোট অনুযায়ী। মেসে অন্তত একজন অ্যাডমিন থাকতে হবে।',
        'সদস্যদের বিবাদে কে ঠিক তা অ্যাপ নির্ধারণ করে না। এটি প্রমাণ ও ভোট লিখে রাখে; নিজের টাকার দায় মেসের সদস্যদেরই।',
      ],
    },
    {
      heading: 'গ্রহণযোগ্য ব্যবহার ও ব্যবহারকারীর কনটেন্ট',
      body: [
        'বেআইনি কিছু পোস্ট করা, সদস্যকে ভয় দেখানো বা হয়রানি করা, কারও পরিচয় নেওয়া, স্প্যাম করা বা অন্য মেসের তথ্য পড়ার চেষ্টা করা যাবে না। চ্যাট, প্রদর্শিত নাম, ছবি, গিল্ডের নাম, ভোট ও বাজারের লেখা ব্যবহারকারীর কনটেন্ট; আপনি যা পোস্ট করেন তার দায় আপনার।',
        'প্রতিটি বার্তা মেস অ্যাডমিনের কাছে রিপোর্ট করা যায়, আর লেখককে ব্লক করা যায়। অ্যাডমিন রিপোর্ট করা বার্তা সরাতে পারেন। পরিষেবার অপব্যবহার করলে অ্যাকাউন্ট স্থগিত হতে পারে, এবং মডারেশনের সিদ্ধান্তের রেকর্ড রাখা হয়।',
        'পরিষেবা চালানোর জন্য আপনার কনটেন্ট সংরক্ষণ ও আপনার মেসের সদস্যদের দেখানোর অনুমতি আপনি মেসগিল্ডকে দিচ্ছেন। মালিকানা আপনারই থাকে।',
      ],
    },
    {
      heading: 'মেসগিল্ড প্রো',
      body: [
        'মূল অ্যাপ ফ্রি: সব সদস্য, সব পুরনো মাস ও সব এক্সপোর্ট। প্রো পুরো মেসের জন্য ঐচ্ছিক অতিরিক্ত, আর লঞ্চের সময় ফ্রি।',
        'পেমেন্ট গেটওয়ে না থাকায় অ্যাপে কিছুই বিক্রি হয় না। আর্লি অ্যাক্সেসের অনুরোধ শুধু আপনার আগ্রহ জমা রাখে; কোনো পেমেন্ট বা সাবস্ক্রিপশনের বাধ্যবাধকতা তৈরি করে না। ভবিষ্যতে পেইড প্ল্যান এলে আগে আর্লি-অ্যাক্সেস মেসগুলোকে জানানো হবে, আর অ্যান্ড্রয়েড অ্যাপে নীতিমালা যেখানে বাধ্যতামূলক করে সেখানে Google Play Billing ব্যবহার হবে।',
        'প্রো প্রিমিয়াম অ্যাভাটার ফ্রেম ও অগ্রাধিকার সেটআপ সহায়তা খোলে। এটি হিসাব বদলায় না, আর মেয়াদ শেষ হলেও ইতিহাস লুকায় না।',
      ],
    },
    {
      heading: 'উপলভ্যতা ও দায়',
      body: [
        'অ্যাপটি যেমন আছে তেমনই দেওয়া হয়। আমরা এটি চালু ও সঠিক রাখতে কাজ করি, কিন্তু ফোন, ব্রাউজার, নেটওয়ার্ক বা হোস্টিং কখনো ব্যর্থ হবে না — কোনো পরিষেবাই এমন প্রতিশ্রুতি দিতে পারে না। যা হারানো চলবে না তা এক্সপোর্ট করুন।',
        'আইন যতটা অনুমতি দেয়, পরোক্ষ বা ফলস্বরূপ ক্ষতি, বা সদস্যদের পরস্পরের পাওনার জন্য মেসগিল্ড দায়ী নয়। বাংলাদেশের আইনে যা সীমিত করা যায় না, তা এখানে সীমিত হয় না।',
      ],
    },
    {
      heading: 'ব্যবহার শেষ করা',
      body: [
        'যেকোনো সময় অ্যাপ থেকে মেস ছাড়তে বা অ্যাকাউন্ট মুছতে পারেন। মুছলে প্রোফাইল নাম-ছাড়া হয় ও সব মেস ছাড়া হয়; বন্ধ মাসের টাকার অঙ্ক থাকে, নাম থাকে না।',
        'এই শর্তের গুরুতর বা বারবার ভঙ্গে আমরা অ্যাক্সেস স্থগিত বা শেষ করতে পারি। তখনও আপনার দেখার অধিকারী রেকর্ডের এক্সপোর্ট চাইতে পারবেন।',
      ],
    },
    {
      heading: 'প্রযোজ্য আইন ও যোগাযোগ',
      body: [
        'এই শর্ত বাংলাদেশের আইনে পরিচালিত। প্রশ্ন থাকলে ' + SUPPORT_EMAIL + ' এ ইমেইল করুন বা হোয়াটসঅ্যাপে ' + SUPPORT_WHATSAPP_DISPLAY + ' নম্বরে লিখুন।',
        'এই পাতা সর্বশেষ হালনাগাদ ২৯ নভেম্বর ২০২৬।',
      ],
    },
  ],
}

const deleteCopy: Record<Lang, { title: string; intro: string; steps: string[]; note: string }> = {
  en: {
    title: 'Delete your MessGuild account',
    intro:
      'You can delete your account without asking a mess admin. Deleting leaves every mess, anonymises your name, email and photo, clears your blocks and signs you out.',
    steps: [
      'Open MessGuild and sign in.',
      'Tap your avatar (top right) to open Your account.',
      'Choose Delete account, then confirm.',
    ],
    note:
      'Settled months keep their amounts without your name. We remove the remaining sign-in identity within 30 days. If you cannot sign in, email ' +
      SUPPORT_EMAIL +
      ' from the address you used, or message ' +
      SUPPORT_WHATSAPP_DISPLAY +
      ' on WhatsApp, and we will verify and delete it for you.',
  },
  bn: {
    title: 'মেসগিল্ড অ্যাকাউন্ট মুছুন',
    intro:
      'মেস অ্যাডমিনের অনুমতি ছাড়াই অ্যাকাউন্ট মুছতে পারেন। মুছলে সব মেস ছাড়া যাবে, নাম, ইমেইল ও ছবি নাম-ছাড়া হবে, ব্লক তালিকা মুছবে এবং সাইন আউট হবে।',
    steps: [
      'মেসগিল্ড খুলে সাইন ইন করুন।',
      'উপরের ডান দিকে অ্যাভাটারে ট্যাপ করে Your account খুলুন।',
      'Delete account বেছে নিয়ে নিশ্চিত করুন।',
    ],
    note:
      'বন্ধ মাসের টাকার অঙ্ক থাকে, নাম থাকে না। বাকি সাইন-ইন পরিচয় ৩০ দিনের মধ্যে সরানো হয়। সাইন ইন করতে না পারলে যে ইমেইল দিয়ে ঢুকতেন সেখান থেকে ' +
      SUPPORT_EMAIL +
      ' এ ইমেইল করুন, বা হোয়াটসঅ্যাপে ' +
      SUPPORT_WHATSAPP_DISPLAY +
      ' নম্বরে লিখুন; যাচাই করে আমরা মুছে দেব।',
  },
}

function PageShell({ children }: { children: ReactNode }) {
  const { t } = useI18n()

  return (
    <div className="min-h-dvh bg-ink-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-bold text-brand-700 hover:text-brand-800"
        >
          <ArrowLeft className="h-4 w-4" /> {t('legal.back')}
        </Link>
        <div className="card mt-4 p-5 sm:p-7">{children}</div>
      </div>
    </div>
  )
}

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const { t, lang } = useI18n()
  const sections = (kind === 'privacy' ? privacy : terms)[lang]
  const title = kind === 'privacy' ? t('legal.privacyTitle') : t('legal.termsTitle')

  return (
    <PageShell>
      <div className="flex items-center gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-extrabold text-ink-900">{title}</h1>
          <p className="text-xs font-semibold text-ink-400">{t('legal.updated')}</p>
        </div>
      </div>

      <div className="mt-5 space-y-5">
        {sections.map((section) => (
          <section key={section.heading}>
            <h2 className="text-sm font-extrabold text-ink-900">{section.heading}</h2>
            {section.body.map((paragraph) => (
              <p key={paragraph} className="mt-1.5 text-sm leading-relaxed text-ink-600">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink-100 pt-4 text-sm font-bold">
        {kind === 'privacy' ? (
          <Link to="/terms" className="inline-flex min-h-11 items-center text-brand-700 hover:text-brand-800">
            {t('legal.termsTitle')}
          </Link>
        ) : (
          <Link to="/privacy" className="inline-flex min-h-11 items-center text-brand-700 hover:text-brand-800">
            {t('legal.privacyTitle')}
          </Link>
        )}
        <Link to="/delete-account" className="inline-flex min-h-11 items-center text-brand-700 hover:text-brand-800">
          {t('account.deleteTitle')}
        </Link>
        <a
          href={supportMailto('MessGuild privacy')}
          className="inline-flex min-h-11 items-center gap-1.5 text-brand-700 hover:text-brand-800"
        >
          <Mail className="h-4 w-4" /> {SUPPORT_EMAIL}
        </a>
      </div>
    </PageShell>
  )
}

export function DeleteAccountPage() {
  const { lang } = useI18n()
  const copy = deleteCopy[lang]

  return (
    <PageShell>
      <div className="flex items-center gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
          <Trash2 className="h-5 w-5" />
        </span>
        <h1 className="text-xl font-extrabold text-ink-900">{copy.title}</h1>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-ink-700">{copy.intro}</p>

      <ol className="mt-4 space-y-2 text-sm leading-relaxed text-ink-600">
        {copy.steps.map((step, index) => (
          <li key={step} className="flex gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-extrabold text-brand-700">
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>

      <p className="mt-4 rounded-xl bg-ink-50 px-3 py-2.5 text-sm leading-relaxed text-ink-600">{copy.note}</p>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <a
          href={supportMailto('Account deletion request')}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-brand-700"
        >
          <Mail className="h-4 w-4" /> {SUPPORT_EMAIL}
        </a>
        <a
          href={`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent('Account deletion request — MessGuild')}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-sm font-bold text-ink-700 transition hover:border-brand-300"
        >
          <MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp {SUPPORT_WHATSAPP_DISPLAY}
        </a>
      </div>
    </PageShell>
  )
}
