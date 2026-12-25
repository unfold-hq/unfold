# Help that people use

Date: 25 December 2026. This is a record of what was read before Help in Unfold was rebuilt, and of the rules that follow from it. The result is described in [browser UI: Help](../../apps/unfold/docs/browser-ui.md#help).

> **Method.** Web searches on 25 December 2026. The pages themselves could not be opened from the network this was written on, so every figure below comes from the search result's own extract of the page it links to and was not checked against the full text. Two suppliers of tour software (Chameleon and Produktly) publish most of the figures. They sell tours, so they have no reason to make tours look bad; their figures still describe tours in many kinds of product, not in tools for developers.

## Verdict

**Answer the question where it comes up, with the person's own work in the answer, and start nothing by itself.** The first version of the guides, one day earlier, was a page of its own with fifteen walks, the first of them six steps long. The figures say that most people would not have found it and would not have finished it.

## What the figures say

| Question | Figure | Source |
| --- | --- | --- |
| Does it matter who starts a tour? | Tours people start themselves are finished by 67% or 69%, tours that start by themselves by 31% or 23% | [Chameleon benchmark, 2025](https://www.chameleon.io/benchmark-report); [Produktly, 88 SaaS companies, January to June 2026](https://produktly.com/research/saas-onboarding-benchmarks-2026) |
| How long may it be? | Finished by 73% at one or two steps, 38% at three to five, 25% at six to eight, 8% at nine or more | [Produktly](https://produktly.com/research/saas-onboarding-benchmarks-2026) |
| Does showing progress help? | About 12% more people finish | [Chameleon](https://www.chameleon.io/blog/effective-product-tour-metrics) |
| Do people finish a checklist? | 19.2% on average, 10.1% at the median, over 188 companies | Userpilot, 2025, quoted by others |
| Does reading a tutorial first make people better? | No. Over 70 people and four applications, those who read the tutorial were not faster or more successful | [Nielsen Norman Group](https://www.nngroup.com/articles/mobile-tutorials/) |
| Does help at the tool work? | People finished seven times as many unfamiliar tasks with help on the tool itself | [ToolClips, Grossman and Fitzmaurice, Autodesk Research](https://research.autodesk.com/app/uploads/2023/03/toolclips-an-investigation-of.pdf_recbnW20cbxDanglq.pdf) |
| Do people read before they start? | No. They start at once and look something up when they are stuck | [The paradox of the active user](https://www.nngroup.com/articles/paradox-of-the-active-user/) |

Products that people in this field like, such as Linear and Postman, let a newcomer work on sample content at once instead of explaining the screens first ([Candu on Postman](https://www.candu.ai/blog/postman-onboarding-ux-lessons)).

## Who reads this

People at an agency of five to eighty: an owner, a tech lead, developers, a product owner. They visit Unfold several times a day for a minute or two. Many of them never see Now first. A message brings them straight to the page of one Work Item, with one question: what do you want from me? A tour offered on the first visit to Now misses them.

They want to be somebody who gives work away and stays in control of it. Two worries stand in the way of that, and neither is about buttons: that agents change something nobody asked for, and that it costs money without anybody noticing. Help answers both by name.

## The rules that follow

1. **On every page, in the same place.** Help opens beside the page and answers with what the page shows.
2. **At most three questions, the likeliest unfolded.** Most visits need one answer.
3. **The person's own work is the example.** An answer holds the question the agent asked, the pull request that waits, the amount that was spent, and the button to do something about it. Nothing is invented: before Unfold read it, the answer leaves it out.
4. **At most three steps on the screen.** Longer walks were cut or split.
5. **Practice instead of an explanation.** One made-up task with three decisions, about a minute. The code and the tests in it run for real, and one of the changes is something nobody asked for, because judging the result is what people have to learn.
6. **Nothing starts by itself.** One line offers help to somebody who arrives from a message for the first time, or whose clicks do nothing. Once a day at most, and never again after they close it or let three pass.
7. **A question without an answer is a finding.** It can be sent as a report in one press, and Unfold counts how often it happens.

## Asking to send notices

Work takes an agent longer than a person's visit, so without a notice somebody has to come back and look. Until 25 December only a phone was offered them; on a computer a person had to find the settings page.

Browsers make this question expensive to ask badly, because a page cannot ask again after **Block**. On the average website that asks, 17% allow notices, 41% block them, 24% close the question and 19% ignore it ([Chrome UX Report, 2020](https://dev.to/chromiumdev/yestifications-exploring-how-users-engage-with-notification-prompts-in-the-chrome-ux-report-4h7c)). Chrome's own early figures said a permission is granted three to four times as often when it follows something the person did ([Chromium, 2016](https://groups.google.com/a/chromium.org/d/msg/intervention-dev/VS-GUct4TtI/R5J23ZANDwAJ)).

So Unfold asks with a card of its own, once per browser, with **Not now** next to it, and lets the browser ask only after **Turn on**. On a computer the card comes when an agent is at work, the moment somebody would otherwise sit and wait, or when something already waits because nobody told them. A first notice follows at once, because a computer can hold notices back without the browser knowing.

## How to see whether it works

Unfold records these product events for the installation's own dashboard ([RFC-0001](../design/rfc-0001-product-events-and-confusion-signals.md)); none of them holds what somebody typed.

| Event | Says |
| --- | --- |
| `help.opened` with `from` | How often people look for help, and whether they found it themselves or took the offer |
| `help.answered` with `guide` | Which questions people really have. A question that comes up often is a screen to improve |
| `help.followed` with `guide` | Whether the answer led to doing it |
| `help.missed` | How often Help had no answer |
| `notice.sent`, `notice.opened` with `trigger` | Whether people open the notices they get, per moment. A moment nobody opens is noise |
| `practice.started`, `practice.finished` with `seconds` and `caught` | Whether people finish the round, how long it takes and whether they saw the surprise |

Compare the share of `practice.started` that reaches `practice.finished` with the 67% to 69% above. When it stays under half after a month, the round is too long or offered in the wrong place.
