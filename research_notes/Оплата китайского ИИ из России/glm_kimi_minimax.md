# Official API payment options from Russia: Zhipu GLM/Z.ai, Moonshot/Kimi, and MiniMax

Research cut-off: 12 December 2026. Scope: direct developer/API billing on the global and mainland-China platforms; no resellers. A documented checkout rail is distinguished below from confirmation that a Russian-issued payment instrument will work.

## Which payment rails does each provider officially document?

### Takeaway
The global platforms differ: Z.ai explicitly documents credit-card top-ups, Moonshot documents credit/debit cards and several other payment account types, and MiniMax documents only the broader categories “Online Payment” and “Bank Transfer.” Their mainland-China platforms document Alipay/WeChat Pay routes, subject to platform conditions. No reviewed official page documents MIR, Sber, or cryptocurrency as an accepted API-payment method.

### Cited Findings
- **Z.ai global API:** the official FAQ directs users to the API billing page for recharge and explicitly discusses recharge by **credit card**. It says **3-D Secure (3DS) verification is not supported**, so a card transaction requiring 3DS cannot be completed through that route. The FAQ does not name accepted card networks or issuer countries. — [Z.ai API FAQ](https://docs.z.ai/help/faq)
- **Z.ai subscription terms:** paid services use a user-supplied “Payment Method”; the terms do not provide a more specific public list of card networks, wallets, or cryptocurrencies. They also distinguish third-party distributor purchases from direct purchases. — [Z.ai Subscriptions, Fees, and Payment](https://docs.z.ai/legal-agreement/subscription-terms)
- **Zhipu/BigModel mainland China API:** the service agreement says users can recharge through **Alipay, bank remittance, and other routes shown by the platform**. The recharge agreement says the currently supported third-party channels are **Alipay and WeChat**, denominated in **RMB**, and requires a **real-name-verified platform account** for recharge. — [BigModel service agreement, sections 3.1 and 5.1](https://docs.bigmodel.cn/cn/terms/service-agreement); [BigModel recharge agreement, sections 3.1, 5.1 and 6.1](https://docs.bigmodel.cn/cn/terms/recharge-agreement)
- **Moonshot/Kimi global OpenPlatform API:** section 5.1 expressly gives **credit or debit card** as an example of a payment method and authorizes Moonshot and its processors to make recurring and/or usage-based charges. Section 5.3 says an enterprise user’s authorized person may use **WeChat Pay, Alipay, bank cards, credit cards, or other lawful payment accounts**. The terms are with Moonshot AI Pte. Ltd. and govern the API services. — [Kimi OpenPlatform Terms of Service, section 5](https://platform.moonshot.ai/docs/agreement/modeluse)
- Moonshot’s global privacy policy names **Stripe, Apple Pay, and Google Pay** as examples of authorized third-party payment processors. The wording is illustrative (“such as”), so it does not establish that every option appears for every API account or country. — [Kimi Privacy Policy, section 4](https://platform.moonshot.ai/docs/agreement/userprivacy)
- **Kimi mainland-China API:** its recharge agreement permits platform-approved third-party channels, specifically **Alipay and WeChat**, and requires a **real-name-verified account** before recharge. — [Kimi Open Platform recharge agreement, sections 3 and 4.2](https://platform.moonshot.cn/docs/agreement/payment)
- **MiniMax global OpenPlatform API:** the official account FAQ documents exactly two funding categories: **Online Payment** and **Bank Transfer**, both under Account → Billing → Balance. It also supports autobilling using a configured payment method. The public FAQ does not identify card networks, issuer countries, Alipay, or crypto for the global online-payment route. — [MiniMax global account FAQ](https://platform.minimax.io/docs/faq/about-account)
- **MiniMax global API billing model:** standard API keys use prepaid account balance and pay-as-you-go deductions in USD. This confirms that the funding methods above apply to direct API usage, rather than only a consumer subscription. — [MiniMax global pricing and billing overview](https://platform.minimax.io/docs/pricing/overview)
- **MiniMax mainland-China API:** online recharge supports **Alipay or WeChat**. Corporate bank remittance is available only to enterprise users, and the remitting bank-account name must match the platform’s real-name-verified entity. — [MiniMax China account FAQ](https://platform.minimaxi.com/docs/faq/about-account)
- **Russian Visa:** Visa’s official suspension statement says transactions initiated with Visa cards issued in Russia no longer work outside Russia. This is a network-level restriction independent of whether a merchant displays a Visa logo. — [Visa, “Visa Suspends All Russia Operations”](https://usa.visa.com/about-visa/newsroom/press-releases.releaseId.18871.html)
- **Russian Mastercard:** Mastercard’s official statement says cards issued by Russian banks are no longer supported by its network regardless of where they are used, inside or outside Russia. The statement separately notes that MIR is unconnected to Mastercard. — [Mastercard, “Statement on Suspension of Russian Operations”](https://www.mastercard.com/us/en/news-and-trends/press/2022/march/mastercard-statement-on-suspension-of-russian-operations.html)

### Inferences
- For direct API use with a foreign card, the most clearly documented routes are **Z.ai global credit-card recharge** and **Moonshot global OpenPlatform credit/debit-card billing**. MiniMax’s “Online Payment” label alone is insufficient to confirm a foreign-issued card route.
- The mainland platforms’ Alipay/WeChat documentation proves merchant-side support only. It does not prove that a Russia-based user can open, verify, fund, or use the wallet.
- No reviewed official provider documentation supports treating **MIR, Sber, or cryptocurrency** as an available direct API-payment rail. “Not officially documented” is the supported conclusion; a universal claim that no account could ever receive such a payment would go beyond the evidence.

### Gaps
- Z.ai does not publicly specify accepted card brands or issuer countries on the reviewed FAQ/terms, nor which cards can avoid 3DS.
- MiniMax global does not publicly explain what instruments “Online Payment” includes or which countries’ bank transfers are accepted.
- None of the reviewed provider pages gives a definitive Russia-specific accepted/rejected payment-method list.
- No official provider documentation was found confirming direct MIR, Sber, or cryptocurrency acceptance.

## Can a user with only Russian payment methods officially pay?

### Takeaway
No provider offers an officially documented, end-to-end confirmed route for a user limited to Russian-issued cards, MIR, Sber, or crypto. Russian Visa/Mastercard cards are blocked for international use by their networks; Alipay appears on mainland platforms, but official documentation reviewed here does not confirm that it is accessible and fundable with only Russian payment methods.

### Cited Findings
- **Russian-issued Visa/Mastercard:** Visa says Russian-issued cards do not work outside Russia, and Mastercard says Russian-bank cards are unsupported wherever used. Consequently, the global card checkout routes documented by Z.ai and Moonshot do not make Russian-issued Visa/Mastercard cards viable. — [Visa suspension statement](https://usa.visa.com/about-visa/newsroom/press-releases.releaseId.18871.html); [Mastercard suspension statement](https://www.mastercard.com/us/en/news-and-trends/press/2022/march/mastercard-statement-on-suspension-of-russian-operations.html)
- **MIR:** none of the Z.ai/BigModel, Moonshot/Kimi, or MiniMax payment documents cited above names MIR. Mastercard’s statement explicitly says MIR has no connection to its brands. — [Mastercard suspension statement](https://www.mastercard.com/us/en/news-and-trends/press/2022/march/mastercard-statement-on-suspension-of-russian-operations.html)
- **Sber:** none of the provider documents cited above names Sber as a checkout method or an approved bank-transfer origin. MiniMax global documents bank transfer generically; MiniMax China restricts its corporate-remittance route to enterprise users whose remitter name matches the verified platform entity. — [MiniMax global account FAQ](https://platform.minimax.io/docs/faq/about-account); [MiniMax China account FAQ](https://platform.minimaxi.com/docs/faq/about-account)
- **Alipay:** BigModel China, Kimi China/global terms, and MiniMax China document Alipay on the provider side. BigModel China and Kimi China also require real-name verification for recharge. — [BigModel recharge agreement](https://docs.bigmodel.cn/cn/terms/recharge-agreement); [Kimi global API terms](https://platform.moonshot.ai/docs/agreement/modeluse); [Kimi China recharge agreement](https://platform.moonshot.cn/docs/agreement/payment); [MiniMax China account FAQ](https://platform.minimaxi.com/docs/faq/about-account)
- **Cryptocurrency:** the reviewed official payment documents list cards, bank transfers/remittances, Alipay, WeChat Pay, and/or generic online payment, but do not list cryptocurrency. — [Z.ai API FAQ](https://docs.z.ai/help/faq); [Kimi OpenPlatform Terms](https://platform.moonshot.ai/docs/agreement/modeluse); [MiniMax global account FAQ](https://platform.minimax.io/docs/faq/about-account)

### Inferences
- **Russian cards only:** no. A Russian-issued Visa/Mastercard cannot be used for these international API checkouts under the card networks’ own rules; MIR has no documented provider route.
- **Russian methods plus an existing Alipay account:** unconfirmed. Provider-side Alipay acceptance is real on the platforms identified above, but wallet eligibility and the ability to fund that wallet solely with Russian methods are separate requirements.
- **Sber bank transfer:** unconfirmed and not an official self-service Russia route. MiniMax’s global bank-transfer option lacks country/bank eligibility details; the mainland corporate route has entity-matching conditions.
- **Crypto only:** no officially documented direct API-payment route was found.

### Gaps
- No official Alipay statement was located that confirms a Russia-based user can complete identity verification and fund Alipay using only Russian-issued payment instruments. Therefore Alipay cannot be classified as a working Russian-only solution.
- No official source was located confirming whether any Russian bank, including Sber, can successfully send an accepted transfer to MiniMax’s global bank-transfer beneficiary.
- Public documentation does not establish whether particular co-badged or tokenized Russian cards behave differently; the Visa/Mastercard network statements still preclude relying on their international rails.

## Are there meaningful free API quotas that can be used without payment, if officially documented?

### Takeaway
Z.ai clearly offers free API text models, and mainland BigModel also defines a time-limited new-customer API trial credit. No comparably general, currently documented free LLM-inference quota was found for Kimi or MiniMax; their paid model pricing is clear, but absence of a public quota should be treated as “not found,” not proof that no promotion exists in an individual account.

### Cited Findings
- **Z.ai global:** the official API pricing table lists **GLM-4.7-Flash** and **GLM-4.5-Flash** as **Free** for input, cached input, cached storage, and output. It also lists **GLM-4.6V-Flash** as free for vision. These are API model prices, not consumer-app allowances. — [Z.ai API pricing](https://docs.z.ai/guides/overview/pricing)
- **BigModel mainland China:** the service agreement defines “platform experience credit” as credit granted for new-customer trial scenarios and usable for model API calls. Unless otherwise specified when granted, it normally expires **30 days after issuance**; the agreement does not state a fixed amount. — [BigModel service agreement, section 2.3](https://docs.bigmodel.cn/cn/terms/service-agreement)
- **Moonshot/Kimi:** the model-pricing page describes model inference as **pay-as-you-go with no subscription plan** and distinguishes it from Kimi membership and Kimi Code. File content extraction and storage APIs are temporarily free, but model input/output tokens are billed; the file allowance is not a free general LLM allowance for Kimi Code CLI. — [Kimi model pricing and billing logic](https://platform.moonshot.ai/docs/pricing/chat)
- Moonshot’s terms permit discretionary promotions such as gifted recharge amounts, vouchers, or trial services, but expressly allow Moonshot to continue or discontinue them and give no standing amount. — [Kimi OpenPlatform Terms, section 5.2 “Promotions”](https://platform.moonshot.ai/docs/agreement/modeluse)
- **MiniMax:** the global LLM pricing table gives paid per-million-token prices for **MiniMax-M4** and **MiniMax-M3.1-Flash**, and the billing section says standard API usage deducts from prepaid balance. No free general LLM quota appears in that pricing section. — [MiniMax global pricing overview](https://platform.minimax.io/docs/pricing/overview)

### Inferences
- **Best documented no-payment API option:** Z.ai’s free Flash text models are the clearest option to test with an OpenAI-compatible client or Kimi Code CLI, subject to account access, model capability, and rate limits. The pricing page establishes a zero price; it does not by itself establish whether a particular account must first attach a payment method.
- BigModel’s new-customer experience credit may be useful for temporary API testing, but its amount and current issuance conditions must be checked in the account.
- Kimi’s temporarily free file APIs and Moonshot’s discretionary promotions are not a documented recurring free model-inference tier.
- MiniMax’s documented free media-input allowances on some video tasks do not amount to free general LLM API usage for coding.

### Gaps
- Z.ai’s public pricing page does not state the free models’ token/request quotas or guarantee that no card is required during account setup; actual rate limits are account-specific.
- BigModel does not state a universal experience-credit amount or guarantee issuance to every new account.
- No current official general free LLM-inference quota was found for Kimi or MiniMax. Account-specific vouchers or invitations were outside what the public documents establish.

## Which route works with a foreign-issued card?

### Takeaway
The two documented global card routes are Z.ai credit-card API recharge and Moonshot/Kimi credit/debit-card OpenPlatform billing. Z.ai’s card must be usable without 3DS. MiniMax global supports online funding but does not publicly identify its card rails, so foreign-card acceptance is unknown; all routes remain subject to issuer/processor approval and none includes Russian-issued Visa/Mastercard.

### Cited Findings
- **Z.ai global:** use the API billing/recharge page with a **credit card**; the official FAQ warns that **3DS is unsupported**. — [Z.ai API FAQ](https://docs.z.ai/help/faq)
- **Moonshot/Kimi global:** use OpenPlatform pay-as-you-go billing with a **credit or debit card**. Moonshot names Stripe among its payment processors and separately lists Alipay/WeChat Pay and bank/credit-card payment accounts in its enterprise payment provisions. — [Kimi OpenPlatform Terms, section 5](https://platform.moonshot.ai/docs/agreement/modeluse); [Kimi Privacy Policy, section 4](https://platform.moonshot.ai/docs/agreement/userprivacy); [Kimi model pricing](https://platform.moonshot.ai/docs/pricing/chat)
- **MiniMax global:** use either **Online Payment** or **Bank Transfer** under Billing → Balance; the official public FAQ gives no foreign-card eligibility or card-network list. — [MiniMax global account FAQ](https://platform.minimax.io/docs/faq/about-account)
- Russian-issued Visa and Mastercard cards are excluded from international card routes by the networks’ own suspension statements. — [Visa](https://usa.visa.com/about-visa/newsroom/press-releases.releaseId.18871.html); [Mastercard](https://www.mastercard.com/us/en/news-and-trends/press/2022/march/mastercard-statement-on-suspension-of-russian-operations.html)

### Inferences
- For a user holding a **non-Russian foreign-issued card**, Z.ai and Moonshot are the best-supported choices from public official documentation. “Documented route” is not a guarantee that every issuing country, card product, or processor risk check will pass.
- A card that mandates 3DS is a poor fit for Z.ai because its FAQ expressly says 3DS is unsupported.
- Moonshot’s global card route is the clearest documented option for its direct pay-as-you-go API; Kimi consumer membership or mobile-store billing is unnecessary for this API route.
- MiniMax cannot be recommended as a confirmed foreign-card route from public documentation alone; its checkout or support would need to confirm the available instrument for the user’s country.

### Gaps
- No provider reviewed publishes an exhaustive accepted issuer-country list or guarantees authorization of a specific foreign-issued card.
- Z.ai does not identify its processor/card networks in the reviewed public FAQ.
- Moonshot’s processor examples do not guarantee Apple Pay or Google Pay availability for every API billing account.
- MiniMax’s global online-payment instrument list is not public in the reviewed documentation.
- No live payment transactions were performed; conclusions are based on official public documentation current at the research cut-off.
