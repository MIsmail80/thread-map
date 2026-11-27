# Chrome Web Store: privacy tab answers (draft)

Fill these into the Developer Dashboard, on the item's **Privacy** tab. Host [PRIVACY.md](PRIVACY.md) at a public URL; the Store requires a privacy-policy link because the extension reads page content.

## Single purpose
> Adds a navigable table of contents of the user's own prompts to ChatGPT, Claude and Gemini conversations.

## Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Saves the user's display settings (theme, panel position and width, label length) locally. |
| Content scripts on chatgpt.com, chat.openai.com, claude.ai, gemini.google.com | Reads the conversation shown on the page to list the user's prompts in a side panel and scroll to them. It works only on these sites. |

- **Remote code:** "No, I am not using remote code." All code is bundled in the package, with no `eval` and no remote scripts.

## Data usage
For each category the Dashboard asks whether the extension *collects or uses* it.
- **Website content:** prompts shown on the page are read **in the browser only**, to render the panel. They are never stored, never transmitted, and never leave the device. Google's definition of "collection" covers data sent off the device. Because of that, the conservative and honest answer is to tick **Website content** and explain that it is processed locally and never transmitted. Decide this together with the certification below.
- Every other category: not collected. That covers personally identifiable information, health, financial and payment, authentication, personal communications, location, web history, and user activity.

## Certifications (all true for this extension)
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

## NEEDS YOU
1. Host PRIVACY.md (for example on GitHub Pages, or as a link to the file in the repository) and add a contact address.
2. Enter the answers above in the Dashboard, and confirm the "Website content" wording.
