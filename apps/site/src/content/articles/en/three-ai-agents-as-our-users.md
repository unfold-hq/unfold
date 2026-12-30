---
title: We gave three AI agents a job as our users. They found 368 problems
description: Just before, 3,291 tests ran without a failure. In half of the fifty worst problems our product said nothing, or said that all was well.
published: 2026-12-30
moment: what-needs-you
counted:
  hit: 25
  of: 50
  caption: '25 of the 50 worst problems came without a warning'
---

On Christmas Eve we gave three AI agents a job. They became users of our own product, Unfold, which hands tickets to coding agents and brings back pull requests. One was the product owner of a bakery's web shop, one a developer, and one the administrator who keeps everything running.

That night the product owner typed one slash too many after the address, and the whole application stopped. In a real installation it would have stopped for everyone. You didn't even have to be signed in to do it.

Minutes before the three began, our test suite had run 3,291 tests without a failure. After nineteen hours they had written down 368 problems. They marked fifty of those "stops the work".

You notice a crash. In half of those fifty, our product didn't show that anything was wrong.

## They had work to do

The product owner wrote tickets, answered questions and changed its mind halfway. The developer reviewed the results on a real GitLab and pushed commits in between. The administrator installed everything on Kubernetes and then took things away: the database, GitLab, the model. All three were Claude agents, each with its own copy of the product.

They worked in rounds, and every round was a situation. Somebody assigns 150 tasks at once, a colleague leaves, or the month ends and the bill has to add up.

They wrote every problem down in the same way: what I did, what I expected, what happened, and how to do it again. Our tests check what we thought of. Somebody who needs a ticket finished also notices that nothing happens.

## Half of the worst problems were silent

Later we read the fifty worst back and asked one thing: what did our product say at that moment? In 25 of them it said nothing, or it said that all was well.

| What the user did                  | What our product said                         | What was true                       |
| ---------------------------------- | --------------------------------------------- | ----------------------------------- |
| Looked for the backup              | "Everything this workbench needs is in place" | There was no backup                 |
| Assigned a ticket during a restart | Nothing                                       | It never arrived                    |
| Sent work back a second time       | Nothing                                       | Only the first time counted         |
| Gave a team another model          | "Nothing is needed now"                       | The waiting tasks would never start |
| Withdrew our key for GitLab        | "Works"                                       | GitLab refused every request        |

If the application stops, you hear about it soon enough. Those waiting tasks would have stayed there until somebody wondered where they were.

So the administrator stopped the database with no screen open, to see who would get a message. Nobody did. Now somebody does: the next time, the database stopped at 01:24:35 and the mail came at 01:30:12.

## Why 3,291 tests didn't see it

Nobody had tested the second time. On GitLab a reviewer could ask for changes once. The second request did nothing.

Nobody had tested 150 at once either. We had built a stand-in for ClickUp, and the administrator assigned 150 tasks in it. We couldn't read them that fast, so we answered every message with a 503. ClickUp sends a refused message again, and after fifteen seconds we had refused 733. The real ClickUp [switches a webhook off after 100 failures](https://developer.clickup.com/docs/webhookhealth), and then nothing arrives any more.

Some of our tests ran against an imitation that was too kind. A paused session could never go on again, because we gave the new Pod the `resourceVersion` of another object. Kubernetes refuses that. Our imitation of Kubernetes took it.

And nobody had built a backup, so nobody had written a test for one.

## What this doesn't tell you

In most rounds a script played the coding agent that Unfold puts to work. So the 368 say nothing about how well agents write code.

The three agents decided for themselves how serious a problem was, and they also repaired most of them, in 192 merged pull requests. Those went through the same checks as any other change. Nobody has gone through all 368 independently, and we didn't measure what the night cost.

When we stopped, 33 problems were still open, none of them among the worst fifty. We stopped because our allowance for AI was nearly used up. The list wasn't finished.

A fuzzer would have found the slash as well. It wouldn't have noticed that there was no backup.

And none of the 368 says "I don't need this". That question you still have to ask people.

## Try it on your own product

You need a copy without real customers in it. Then write down a job, not a list of things to check. This is an example, not the text we used:

> You are the product owner of a web shop. This week you want to start selling gift cards, and you use our product to get that done. Use the screens and the manual. When something goes differently than you expected, write down what you did, what you expected, what happened and how to do it again. Then go on with your work.

After that, let things go wrong. Have it do everything twice, and then 150 times at once. Take a service away and see who gets a message.

## And try the slash on your own server

This is a whole server in Node, with the line that stopped ours:

```js
import http from 'node:http';

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.end(url.pathname);
  })
  .listen(3000);
```

Start it and run `curl http://localhost:3000//`. After two slashes `new URL` expects a host name, and there is none. It throws `Invalid URL`, nothing catches that, and the process ends. We tried it on Node 22 and Node 26. The [documentation of Node 18](https://github.com/nodejs/node/blob/v18.20.8/doc/api/http.md#messageurl) still has a line like this as its example, so it may be in your code too.

Today's [documentation](https://nodejs.org/api/http.html#messageurl) puts the host and the path in one string first. Then `//` is just a page you don't have:

```js
const url = new URL(`http://localhost${req.url}`);
```

Catch errors around your handler as well, because the next one will come from another line.

Ours was repaired at 05:24 that night. The other 49 are in [our list of the worst fifty](https://github.com/unfold-hq/unfold/blob/development/docs/research/2026-12-25-three-simulated-users.md), with what our product said each time and the pull request that repaired it.
