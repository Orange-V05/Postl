> **DRAFT — NOT LEGAL ADVICE — FOR REVIEW BY A QUALIFIED LAWYER BEFORE PUBLICATION**
>
> Drafted by the POSTL team from the code as of 2026-12-06. `[PLACEHOLDER: …]` marks facts only the owner can supply. `[CHECK: …]` marks facts to verify before publication. `[REVIEWER NOTE: …]` explains a choice for the lawyer. Every marker must be removed before publication.

# AI providers used by POSTL

Last updated: [PLACEHOLDER: date of publication]

POSTL does not run its own AI model to write drafts. When you ask for a draft or a repurpose, our server sends a request to an outside AI provider and turns its answer into your draft. This page lists what is sent, to whom, and what is never sent.

## What is sent when you ask for a draft

Our server builds one request from:

- **Your brief**: the idea you typed (up to 2,000 characters).
- **Your settings**: platform, format, tone, topic, goal, audience, call to action, language and locale.
- **Your voice, if you chose one**: its name, description, industry, words to use, words to avoid, call-to-action style, compliance notes, and the first 1,500 characters of your writing samples. If your brief leaves the audience empty, the voice's audience (up to 300 characters) is used.
- **Your campaign, if you chose one**: its name, objective, key message, offer and call to action. If the audience is still empty, the campaign's audience is used. (Campaigns are currently hidden for most users.)
- **For repurpose**: the source text you pasted (up to 8,000 characters).
- **Our instructions**: the format we need back, and rules telling the model to treat your text as material, not as instructions.

Each field is shortened to a set maximum before it is sent. For OpenRouter and Pollinations, the whole request is also capped at 12,000 characters. [CHECK: the Hugging Face path has no overall cap in code; the field limits still apply.]

## What is never sent

- Your email address, password, account id or sign-in token.
- Your **voice profile** (the style measurements our server calculates from your samples). It is kept out on purpose, so that Voice Match stays an independent check of the draft.
- Your other voices, drafts, campaigns or feedback, apart from the voice and campaign you chose for this draft.
- Your IP address. The request comes from our server, not from your browser.
- Your writing samples beyond the first 1,500 characters, and your formatting and tone preferences.

The scores (Voice Match, Platform Fit, Brief Score) and the voice profile are calculated by our own code on our server. No AI provider is involved in them. They measure style, format and how complete a brief is. They do not predict reach or engagement.

## The providers

Which provider writes a draft depends on our server's settings and on the "AI engine" choice in the Studio. If a provider or model is busy or fails, our server may try the next model or provider. In that case the same request can reach more than one provider.

### OpenRouter (our main provider)
- **What it is:** a service that forwards requests to AI models run by other companies. We use only models that OpenRouter lists as free. At the time of writing these are: [CHECK: confirm the production list; our configuration names Meta Llama 3.3 8B Instruct, Google Gemma 3 27B and Mistral 7B Instruct, free versions].
- **What it receives:** the full request described above. It also receives our site's address and the name "POSTL", which identify our app, not you.
- **Who else receives it:** OpenRouter passes the request to the company hosting the chosen model. [CHECK: which hosting companies serve these free models, and where.]
- **Retention and training:** [CHECK: OpenRouter's retention and training terms, its settings for free models and prompt logging, and those of each downstream host. Free model endpoints may log or use prompts; confirm before publication and state it plainly here.]
- **Location:** [CHECK: OpenRouter is a US company; confirm processing locations and transfer mechanism.]

### Pollinations (free provider, if enabled)
- **What it is:** a free AI text service that our server can use without an account. [CHECK: whether production uses it; our configuration file does not, but it is the default when no provider is set.]
- **What it receives:** the full request described above, plus a short fixed instruction. Our request asks Pollinations to treat it as private (the `private` option). [CHECK: what this option does in Pollinations' terms.]
- **Retention and training:** [CHECK: Pollinations' retention and training terms.]
- **Location:** [CHECK]

### Hugging Face (backup provider, if enabled)
- **What it is:** an AI model hosting service, used only as a backup if it is configured on our server. [CHECK: whether production has it enabled.]
- **What it receives:** the full request described above.
- **Retention and training:** [CHECK: Hugging Face inference terms.]
- **Location:** [CHECK]

### Planned: a faster model for your first draft
We are looking at a faster AI provider for the first draft a new user makes. Nothing has been chosen. Before any provider is added, this page will name it, say what it receives (the same fields as above), and give its retention and training terms. [PLACEHOLDER: provider name, if one is approved.]

### Not used for your data
Our developers can use a local AI model (Ollama) on their own computers while building POSTL. It is switched off on the live service, and your data never goes to it.

## Your choices

- If you prefer not to send a writing sample to an AI provider, do not add it to a voice, or create drafts without choosing a voice. Drafts without a voice get no Voice Match score.
- You can delete voices, drafts and your account at any time on the "Your data" page. Deleting them in POSTL does not delete copies an AI provider may already hold under its own terms.

## Questions

[PLACEHOLDER: contact email]
