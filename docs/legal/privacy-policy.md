> **DRAFT — NOT LEGAL ADVICE — FOR REVIEW BY A QUALIFIED LAWYER BEFORE PUBLICATION**
>
> Drafted by the POSTL team from the code as of 2026-12-06. `[PLACEHOLDER: …]` marks facts only the owner can supply. `[CHECK: …]` marks facts to verify before publication. `[REVIEWER NOTE: …]` explains a choice for the lawyer. Every marker must be removed before publication.

# POSTL privacy policy

Last updated: [PLACEHOLDER: date of publication]

This policy explains what POSTL stores about you, why, who else receives it, how long we keep it, and how you can download or delete it.

## 1. Who we are

POSTL is run by [PLACEHOLDER: legal entity name], [PLACEHOLDER: registered address], [PLACEHOLDER: company registration number, if any].

Contact for anything in this policy: [PLACEHOLDER: contact email].

Data protection officer: [PLACEHOLDER: name and contact, or "we have not appointed one" if not required].

EU representative: [PLACEHOLDER: only if the entity is outside the EU].

For the data described here, we are the "controller": we decide why and how it is used.

## 2. What POSTL does, in short

POSTL helps you write social media posts that sound like you. You give it examples of your writing (a "voice") and a short brief. POSTL sends the brief and parts of your voice to an AI provider, which writes a draft. Our own server then scores the draft. These scores measure style and format only. They do not predict how many people will see or react to a post.

## 3. What we collect and why

[REVIEWER NOTE: the legal bases below are our suggestion. Please confirm or change each one.]

### Your account
- **Your email address and password.** You sign up with an email and password. Google Firebase Authentication handles these for us. We never see your password, and it is not stored in our own database.
- **When your account was created and when you last signed in.** Firebase Authentication records these.
- Why: to let you sign in and keep your work private to you. Legal basis: performing our contract with you [CHECK].

### Your voices
When you create a voice, we store what you enter:
- its name, a description, your audience and industry;
- words to use and words to avoid, your call-to-action style, compliance notes;
- tone and formatting preferences;
- your writing samples (up to 12,000 characters per voice).

Our server also works out a **voice profile** from your samples and stores it with the voice. The profile is style measurements, such as average sentence length, how often you use emoji or line breaks, and your most characteristic words. It is calculated by our own code; no AI provider is involved.
- Why: to write drafts in your voice and to show how close each draft came. Legal basis: contract [CHECK].

### Your drafts
When you save a draft (drafts are saved to your Library when generated), we store:
- the text and any image idea;
- the platform, format, topic and tone;
- the AI engine used, and the Platform Fit score;
- which voice and campaign it used, if any;
- when it was made, its status, whether you marked it a favourite, and, for repurposed drafts, what it came from.

We do not store your brief with the draft. [CHECK: see "Feedback" below, which can include it.]
- Why: so you can find, reuse and manage your drafts. Legal basis: contract [CHECK].

### Campaigns
If you use campaigns, we store what you enter: name, objective, audience, offer, key message, call to action, channels, tags, status, dates and notes. Campaigns are currently hidden for most users. [CHECK: still accurate at publication.]

### Feedback
When you rate a draft or send feedback, we store:
- the rating or like/dislike, your message, which draft it was about, and the request code;
- in some cases, the brief and the draft text it refers to.
- Why: to improve POSTL. Legal basis: [CHECK: legitimate interests, or contract].

### Daily usage counts
For each day, we count how many drafts and repurposes you made, so we can apply the free daily limits (currently [CHECK: 25 drafts and 10 repurposes a day]). Legal basis: contract and legitimate interests (fair use) [CHECK].

### Older profile record
Earlier versions of POSTL may have created a simple profile record for your account. The current app does not use it, but it is included when you download or delete your data.

### Technical data
- **Request codes.** Each request to our server gets a random code. If something goes wrong, we may show you this code so you can send it to us.
- **Server logs.** Our server writes logs with request codes, error codes, timings and a scrambled (hashed) form of internal ids. They do not contain your email, your writing or your drafts. [CHECK: retention of logs at our hosting provider, and whether the hosting provider's own request logs include IP addresses.]
- **Security reports.** Your browser may send us a report when our security policy blocks something on a page. We keep only: which rule was triggered, the website the blocked item came from, the page path (without anything after a "?"), and whether it was blocked or only reported. We do not keep your IP address or account.
- **Rate limiting.** To stop abuse, our server counts requests in memory for short periods. The general limit is counted per IP address, over 15 minutes. The AI limit is counted per account, per minute. These counts are not written to any database, and they disappear when the period ends or the server restarts.
- **Short-term draft cache.** To avoid repeating identical requests, our server keeps recent drafts in memory for up to one hour, under a scrambled key. It is lost when the server restarts.
- Legal basis: legitimate interests in running a secure, reliable service [CHECK].

### On your device
Your browser stores, on your device only:
- your sign-in session (Firebase Authentication);
- your current unfinished brief;
- up to 8 recent briefs, your preferences and simple usage counts;
- whether you finished or skipped the first-run setup;
- short-lived notices.

These are needed for the app to work. They are not advertising cookies, and we do not read them from your device for any other purpose. [CHECK: whether any of these needs consent under the ePrivacy rules where you operate.]

### Usage statistics (planned, only with your consent)
We plan to count how POSTL is used: for example sign-ups, drafts made, and whether people come back within a week. We will do this only if you choose "Allow". The counts will not include your email, your writing or your drafts, and will not be linked to your account. They will use a random id stored in your browser, which is deleted if you say no or change your mind. The provider will be [PLACEHOLDER: analytics provider name], hosted in the EU. You can change your choice at any time in "Your data". Legal basis: consent.

[REVIEWER NOTE: earlier builds could load Google Analytics. The engineering plan (spec 025) removes it before this policy is published. Confirm it is gone at publication.]

### Error reports (planned, only with your consent)
We plan to collect reports of errors in the app and on our server, so we can fix them. Reports from your use of POSTL will be sent only if you allow "Error reports" in "Your data". Before a report leaves your browser or our server, we remove emails, sign-in tokens, request contents, your writing and drafts, your account id and your IP address. We keep the request code, the error, and your browser and system type. Server faults that are not linked to any request (for example a failure while our server starts) may be reported without your consent; they contain no personal data. The provider will be [PLACEHOLDER: error-tracking provider name], hosted in the EU. Legal basis: consent [CHECK: whether request-free server reports need a basis at all].

## 4. What we do not collect or do

- We do not ask for or store payment details. [CHECK: POSTL is free at publication.]
- We do not connect to or post on your social media accounts. [REVIEWER NOTE: a planned feature (posting and scheduling on LinkedIn, Threads, Bluesky) will change this. The policy must be updated before it launches.]
- We do not collect your location, contacts, camera or microphone.
- We do not use advertising trackers or sell your data.
- We do not send your voice profile to any AI provider. Only the text fields described in "AI providers" below are sent.
- We do not train our own AI models on your content. For what AI providers may do, see our AI providers page and section 6.
- The scores we show (Voice Match, Platform Fit, Brief Score) are calculated by our own code. They measure style, format and how complete a brief is. They never predict reach or engagement.

## 5. Who else receives your data

We use these service providers ("processors"). Each one receives only what it needs to do its job.

- **Google Firebase** (Authentication and Firestore database): stores your account and everything in section 3 that is saved. Database location: [CHECK: Firestore region of the project].
- **Render**: runs our server. Your requests, including your brief and voice text, pass through it while a draft is made. Region: [CHECK: Render service region; none is set in our configuration].
- **Vercel**: serves the POSTL website to your browser. [CHECK: what Vercel logs about visits, and for how long.]
- **AI providers**: receive your brief and parts of your voice to write a draft. See the separate AI providers page for exactly what is sent, to whom, and on what terms.
- **Usage statistics** (planned, only with consent): [PLACEHOLDER: analytics provider name].
- **Error reports** (planned, only with consent): [PLACEHOLDER: error-tracking provider name].

We may also disclose data if the law requires it. [CHECK: wording.]

## 6. International transfers

Some of these providers are based in, or process data in, countries outside the EU/EEA, including the United States. [CHECK: for each provider, the transfer mechanism (adequacy decision, EU-US Data Privacy Framework, or standard contractual clauses), and list it here.]

## 7. How long we keep your data

- **Account, voices, drafts, campaigns, feedback, usage counts:** until you delete them or delete your account. [REVIEWER NOTE: daily usage counts and feedback currently have no automatic expiry. Tell us if you advise one.]
- **Drafts cached in server memory:** up to one hour.
- **Rate-limit counters:** up to 15 minutes, in memory only.
- **Server logs:** [CHECK: retention at Render].
- **Copies held by AI providers:** according to their terms; see the AI providers page.
- **Backups:** [CHECK: whether Firestore backups or point-in-time recovery are enabled, and for how long].
- **Usage statistics and error reports** (when introduced): [PLACEHOLDER: retention period set at the provider].

## 8. Your rights and how to use them

You can do most of this yourself, in POSTL, on the "Your data" page:

- **Download your data.** "Download my data" gives you one file (JSON) with your account details (email, account id, created and last sign-in times), drafts, voices (with their voice profiles), campaigns, feedback, daily usage counts and any older profile record.
- **Delete your account and data.** "Delete my account and data" permanently deletes the same items. It then deletes your sign-in account. This cannot be undone. If it stops part-way, pressing it again is safe and finishes the job.
- **Correct your data.** You can edit your voices and campaigns, and delete individual drafts, voices and campaigns at any time.

Deleting your account does not reach:
- text already sent to an AI provider (their own terms apply);
- server logs (which hold no content);
- usage statistics or error reports, which are not linked to your account.

You also have the right to access, correct, delete, restrict or object to our use of your data, to data portability, and to withdraw consent at any time (without affecting what happened before). To use any of these, write to [PLACEHOLDER: contact email]. We will answer within one month [CHECK].

You can complain to a data protection authority, in particular in the EU country where you live or work. Our lead authority is [PLACEHOLDER: supervisory authority, if applicable].

## 9. How we protect your data

- Our database rules let each account read and change only its own documents. Usage counts can be changed only by our server.
- All traffic is encrypted (HTTPS). The website sends standard security headers.
- Our server limits how often requests can be made.
- Text you write is treated as data, not instructions, when we build requests to AI providers. This makes it harder for text inside a writing sample to change what the AI is told to do.
- Our logs leave out your writing and drafts, and scramble internal ids.

No system is perfectly secure. If a breach affects your data, we will tell you and the authorities as the law requires.

## 10. Age

POSTL is not meant for anyone under [PLACEHOLDER: minimum age, e.g. 16]. We do not knowingly collect data from children. [REVIEWER NOTE: the app does not check age at sign-up today.]

## 11. Changes to this policy

If we change this policy, we will update the date above. If a change is significant, we will tell you in the app before it applies. [CHECK: notice period.]

## 12. Contact

[PLACEHOLDER: legal entity name], [PLACEHOLDER: address], [PLACEHOLDER: contact email].
