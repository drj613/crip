# crip

Systematic fault injection for Blood. It turns the services your code depends on against it, one call
at a time, and tells you which attack broke it. It works on services you write, and comes with rivals
for Blood's own: files, network, clock, processes and the rest, plus SQL databases and HTTP clients.

```text
crip: naive checkout: 1 call, 5 attacks, 2 broke it
  BROKEN: customer charged 2 times
    call 1  Payments.charge  <- lied: it worked, but reported Timeout
    call 2  Payments.charge
    replay with only: "1:lie:Timeout"
    also broken by: "1:repeat"  Payments.charge
```

> Early and experimental. Built and tested with Blood 0.0.21 and 0.0.22 on Linux x86-64 only. It loads
> on 0.0.19 and 0.0.20 too, where its own tests aren't run and `UnixRival` doesn't work.

## Install

In your project:

```sh
blood pkg add github:drj613/crip@v0.7.0
```

It needs no capabilities. To try the examples here, clone this repository and run `blood pkg fetch`,
then `blood test`.

To use a copy in a folder of your own instead, list it as a member in a `workspace.blood` next to your
package. Blood then wants `toolchain` and `grants` there, not in `package.blood`. Copy only crip's `src` and
`package.blood`. Its own `workspace.blood` is for working on crip, and names the version of Blood used for that.

## Use it

Put `@derive(crip.Rival)` on a service. It writes a layer, `Payments.Rival`, from the operations and
errors the service already declares:

```blood
namespace app

@derive(Copy, Eq, Show) pub struct Declined {}
@derive(Copy, Eq, Show) pub struct Timeout {}

@derive(crip.Rival)
pub service Payments {
    fn charge(order: str, cents: u64) fails { Declined, Timeout }
    fn taken(order: str) -> u64
}
```

Then write a scene. It sets up a fresh world, does the work, and answers `.None` if every rule held
or `.Some("what broke")`. `crip.assault` runs it once untouched, then once per attack:

```blood
test "checkout never charges twice" {
    provide { crip.Plot.Live } {
        crip.assault("checkout", .{ honest: ["Declined"] }) {
            provide { Payments.Fake, Payments.Rival } {
                let _: Option<()> = try checkout("order-1")
                crip.Plot.truce()
                if Payments.taken("order-1") > 1 { .Some("charged twice") } else { .None }
            }
        }.assert_survived()
    }
}
```

- Provide the rival **after** the layer it corrupts.
- Provide your fakes **inside** the scene, so each run starts clean.
- Call `crip.Plot.truce()` before checking your rules, or the checks get attacked too.
- Do the work on one thread. Calls from parallel tasks arrive in a different order each run, which is
  reported as `DRIFTED`. For code that starts tasks, provide `std.tasks.Tasks.Deterministic`.
- Random names in a call's name drift too. Blood's own temporary files are shown without their numbers, as
  `/etc/.app.blood-tmp-*`. For names your program makes up, see [below](#names-your-program-makes-up).
- Check that the scene did its work. If the set-up fails quietly, nothing is saved, no rule breaks, and
  the test passes. This rule catches it:
  `if crip.Plot.untouched() && !saved { return .Some("the untouched run saved nothing") }`. If a rule looks for
  a message, check that the untouched run has that message where the rule looks.
- When your program gives up, end its part of the scene there too, as the real one would. A scene that goes
  on using it can break in ways that the program can't.
- A rule that counts, such as "exactly 3 requests", breaks for correct code too: in an outage the
  later ones are never sent. Count at most, or only what was said to have worked.
- Check both "it said saved, so it's there" and "it said it failed, so nothing changed". The second finds
  work that fails after its change is made, as when clearing up goes wrong. After a `lie` no code can know
  better, so give that rule a scene with `skip: ["lie"]`.
- When you fix something, run the whole scene again, not only the replay. A first fix often misses a case
  close to the one that was found. Then run the project's own tests: crip knows only the rules in your
  scenes, and a fix can break one that isn't there.
- When a read that fails breaks a rule, ask which ordinary file would make it fail, such as one with a typo
  or in another text encoding. That is often easier to show than a broken disk, and more likely.
- Blood wants a test to end in `()`. Finish with `.assert_survived()`, or put `let _ =` in front. A `try`
  around calls with more than one kind of error needs a type: `let done: Option<()> = try save_and_load()`.

A scene can be a function, shared by several tests. It provides the rival and lists what it needs, and each
test provides the fakes:

```blood
fn checkout_scene(order: str) -> Option<str> needs { Payments, crip.Plot } {
    provide { Payments.Rival } { let _: Option<()> = try checkout(order) }
    crip.Plot.truce()
    if Payments.taken(order) > 1 { .Some("charged twice") } else { .None }
}

crip.assault("checkout", .{}) { provide { Payments.Fake } { checkout_scene("order-1") } }.assert_survived()
```

Tests in other files can call it too. A rival derived on a `priv struct` works only in the file that derives
it. To use the rival itself in several files, leave out `priv`.

After a truce, calls aren't attacked, so it's also the place to ask for the work again. A failure should
never leave something behind that blocks every later try, such as a temporary file or a held lock:

```blood
crip.Plot.truce()
if (try save_settings("newer")) is .Err(_) { return .Some("can never save again") }
```

`examples/checkout` is the whole thing, with a buggy checkout and a fixed one.

### Names your program makes up

Get them from a service of your own. In the scene, answer with `crip.Plot.fresh()`: a number that is new
each time, and the same in every run.

```blood
priv layer Names.Counted: Names needs { crip.Plot } {
    fn next() -> str { "job-${crip.Plot.fresh()}" }
}
```

## The attacks

| Attack | What happens | What it catches |
|---|---|---|
| `refuse` | The call never runs and reports an error. Tried once per declared error. | Missing or wrong error handling |
| `lie` | The call runs, then reports an error anyway, like a lost reply. | Retries that do the work twice |
| `twist` | The caller gets a legal answer that's easy to forget, such as an unset variable or a short read. | Assumptions about the happy path |
| `repeat` | The call runs twice and answers once, like a duplicate delivery. | Operations that aren't safe to repeat |
| `outage` | A refused call's error lasts, so trying again fails too. If it means the whole service is in trouble, so do its other calls. | Retries that give up badly, and cleanup that needs the service that failed |
| `crash` | The program dies at the call. Nothing more runs, not even cleanup, until the scene restarts it. | Work left half done, and recovery that can't pick it up |
| `cut` | The power goes out, and what wasn't flushed to the disk is lost or torn. | Missing flushes, and flushes in the wrong order |
| `meanwhile` | Someone else does their work just before the call. | Checking first and changing after, as if nothing could happen in between |

The first four and `outage` are always tried. The others need a line in your scene, described below.

Error fields are filled from the call's own arguments when the name and type match, else with zeros,
empty strings and lists, or an enum's first variant.

An outage is tried only after the single refusal broke nothing and a later call could tell the
difference. It ends at a restart, at the truce, after failing 100 calls, or when half of what `max_calls`
had left is used up, so code that retries until it works isn't stuck. How far it reaches depends on the
error's name:

- `Timeout`, `Busy`, `Connection`, `Unavailable`, `Offline`, `EIO`, `ENOSPC` and others like them stop
  every call to the service that can report them.
- Most others, such as `Denied` or `Declined`, stop only the same call: being refused one file says
  nothing about the next.
- `Fs.exists` and `Fs.stat` are the exception: they are only `Denied` as part of a whole folder going off
  limits. Code that carries on after such a look is only found out if what it harms is in another folder, so
  keep a lock and its data apart in your scene. For a name right under `/` or in the working folder, only that
  name goes off limits, with all in it.
- `NotFound`, `Exists` and others about what was asked for never last.

If an outage that lasts breaks nothing either, crip also tries ones that end: after 2 calls, after 3, and
in time for just the last call to work. They find code that gives up on one thing and carries on with the
next, such as a queue that skips a message. `"1:outage:Timeout:3"` fails three calls.

### Crashes

crip crashes your program only if the scene says where it starts again, with `crip.Plot.restart()`.
Here `Foe.Fs` is a [rival for files](#bloods-own-services):

```blood
crip.assault("settings", .{}) {
    provide { std.sys.MemFs } {
        std.sys.Fs.make_dir_all("/etc") ?? ()
        std.sys.Fs.write("/etc/app", std.bytes.of_str("old")) ?? ()
        provide { Foe.Fs } {
            let _: Option<()> = try save_settings("new")
            crip.Plot.restart()
            crip.Plot.truce()
            let text = std.sys.Fs.read_text("/etc/app") ?? ""
            if text == "old" || text == "new" { .None } else { .Some("settings are \"$text\"") }
        }
    }
}.assert_survived()
```

Say `save_settings` writes straight into the file, and puts the old text back if that fails. No single
failure breaks it. A crash does, and so does a disk that stays full:

```text
crip: settings: 5 calls, 15 attacks, 3 broke it
  BROKEN: settings are ""
    call 1  Fs.read_text(/etc/app)
    call 2  Fs.open(/etc/app)
    call 3  Fs.write_all(/etc/app)  <- crashed: nothing runs until the restart
    call 4  Fs.close(/etc/app)
    call 5  Fs.open(/etc/app)  <- never ran
    call 6  restart
    replay with only: "3:crash"
    also broken by: "3:outage:ENOSPC"  Fs.write_all(/etc/app)
```

Writing a second file and renaming it over the first survives them all.

- Restart in every run, crashed or not. Put any recovery your program does on startup after it, and
  before the truce if you want that attacked as well. A restart after the truce works too: the work is
  crashed, and nothing after it is attacked.
- Your code sees a crash as an error from every call, and what it answers then means nothing. For a rule
  like "it said saved, so it's there", or its opposite, check `!crip.Plot.crashed()` first.
- Calls that can't fail but do answer something, such as `debit() -> u64`, still run after a crash, and so
  does closing. Nor is a crash ever placed at one, so work left half done just before it isn't found. If
  the real call can fail, declare its error.
- A program that loops for as long as every call fails traps after 100,000 calls. Skip `"crash"` for it.
- Memory outlives the crash. Give your recovery fresh layers for anything that wouldn't.
- With `depth: 2` and a second `restart()`, the recovery is crashed too.
- `ONLY LOOKED` in the report's first line means that none of the scene's calls can change anything, so a crash or
  a power cut has no work to interrupt. If the scene was meant to change something, its set-up may have failed
  quietly. The test still passes.
- `MemFs` keeps every write, as a disk does when only the program dies. To lose what wasn't flushed, cut
  the power.

### Power cuts

Use Blood's `SimDisk` and `SimFs`, and call `crip.power_cut()` where you would call `restart()`:

```blood
crip.assault("settings", .{}) {
    provide { std.sim.SimDisk, std.sys.SimFs } {
        std.sys.Fs.make_dir_all("/etc") ?? ()
        std.sys.Fs.write("/etc/app", std.bytes.of_str("old")) ?? ()
        let saved = provide { Foe.Fs } { (try save_settings("new")) is .Ok(_) }
        crip.power_cut()
        crip.Plot.truce()
        let text = std.sys.Fs.read_text("/etc/app") ?? ""
        if text != "old" && text != "new" { .Some("settings are \"$text\"") }
        else if saved && !crip.Plot.crashed() && text != "new" { .Some("said saved, but it wasn't") }
        else { .None }
    }
}.assert_survived()
```

Say `save_settings` now writes a second file and renames it over the first, but never flushes it:

```text
crip: settings: 5 calls, 29 attacks, 3 broke it
  BROKEN: said saved, but it wasn't
    call 1  Fs.open(/etc/app.new)
    call 2  Fs.write_all(/etc/app.new)
    call 3  Fs.close(/etc/app.new)
    call 4  Fs.rename(/etc/app.new -> /etc/app)
    call 5  power cut  <- /etc/app is as it was before
    replay with only: "5:cut:lose2"
    also broken by: "5:cut:lost"  power cut
  BROKEN: settings are ""
    call 1  Fs.open(/etc/app.new)
    call 2  Fs.write_all(/etc/app.new)
    call 3  Fs.close(/etc/app.new)
    call 4  Fs.rename(/etc/app.new -> /etc/app)
    call 5  power cut  <- /etc/app is empty
    replay with only: "5:cut:lose3"
```

No seed or luck is involved. crip cuts the power after the work, and after a crash at each call. Each time
it tries losing everything that wasn't flushed, all but one thing, and only one thing: the changed names
in one folder, or the changes to one file. It also tries keeping part of a file. After any other attack it
tries only losing everything, and not even that once a cut has broken a rule by itself. So fix that one,
then run it again.

- The first rule there, all of the old file or all of the new one, is what most programs need. The second,
  that what was said to be saved is there, needs a flush of the file and its folder at every save. Leave it
  out if yours doesn't promise that.
- Cut the power in one scene, and leave it out of the others. A missing flush breaks nearly every rule that
  is checked after a cut.
- The report says what was lost. In a replay such as `"6:cut:lose3"`, the number stands for one folder or
  file. A replay fails when nothing on the disk has that number any more, or the cut loses nothing, but
  crip can't tell when the number now means another file.
- The untouched run keeps everything, so a broken rule there is a plain bug.
- Set up the scene with `Fs.write` and `Fs.make_dir_all`, which are flushed at once. If your program's
  own code does the set-up and doesn't flush, every cut can lose that as well, and break rules that
  have nothing to do with the work. Call `crip.settle()` after it: all on the disk so far is safe.
- When the calls are too many to show, the report keeps the last ones that wrote or renamed each lost
  file, and the two after each, where the flush should be.
- The disk is stricter than some real ones. Linux's ext4, as usually set up, flushes a new file by itself
  when it is renamed over an old one. Other file systems don't, and nothing promises it.
- A bug that needs two separate things lost, and the rest kept, can be missed.
- `SimDisk` always keeps new folders, and either all or none of the changed names in one folder. It counts
  a sync with `.Ordered` as flushed. Leave its `ordered_volatile` fault off, or `power_cut` traps, and
  `subsector_tear` too, or cuts named `zero` do something else.
- Files written by C code or by another program aren't on the simulated disk, so no cut reaches them. Try
  those by hand: keep the files on a mounted disk image (`mount -o loop`), copy the image while it is still
  mounted, then mount the copy and see what is there.
- A folder removed or renamed without flushing the one around it can come back. crip looks for that only
  when it was done through a rival.
- A cut counts as one attack towards `depth` only for what comes after it. With `depth: 2` and a second
  `power_cut()`, the recovery is attacked too.

When a flush fails with `EIO`, Linux throws away what it couldn't write, so flushing again succeeds and
saves nothing. Under an `FsRival`, the same goes for `Fs.sync` until the file is written again. Together
with a power cut, that catches code that retries the flush alone.

### Someone else at work

Code can survive every failure and still break when two people, workers or requests use the same data at
once. Write what the other one does as a layer for `crip.Meanwhile`, and provide it with
`crip.Plot.Shared`:

```blood
priv layer OtherCustomer: crip.Meanwhile needs { Bank } {
    fn act() { let _: Option<()> = try withdraw(80) }
}

test "two withdrawals never overdraw the account" {
    provide { crip.Plot.Live } {
        crip.assault("withdraw", .{ skip: ["repeat"] }) {
            provide { Bank.Fake, OtherCustomer, crip.Plot.Shared } {
                provide { Bank.Rival } { let _: Option<()> = try withdraw(80) }
                crip.Plot.truce()
                if Bank.paid_out() > 100 { .Some("paid out ${Bank.paid_out()} of 100") } else { .None }
            }
        }.assert_survived()
    }
}
```

Say `withdraw` asks for the balance, then pays out if there is enough:

```text
crip: withdraw: 2 calls, 4 attacks, 1 broke it
  BROKEN: paid out 160 of 100
    call 1  Bank.balance
    call 2  Bank.pay_out  <- meanwhile: someone else went first
    replay with only: "2:meanwhile"
```

- The rival goes in a second `provide`, so that it attacks your code and not the other customer's.
- `act` runs from start to finish between two of your calls, once per attack. Two people taking turns
  within their work isn't tried.
- Your rules have to hold whether or not the other one acted.
- Code that checks a file and then writes it always has a gap in between, and `meanwhile` always finds it. To
  leave that gap out and keep every other attack, name the call that writes, as in
  `skip: ["Fs.write:meanwhile"]`.
- If your code holds a lock across a call and `act` wants the same lock, the test hangs.

## Options

| Option | Default | Effect |
|---|---|---|
| `depth` | `1` | Calls attacked per run. `2` also attacks your recovery, such as the retry. A power cut can follow any of them. |
| `honest` | `[]` | Errors never used to lie. A `Declined` payment really wasn't taken; a `Timeout` may have been. `"Fs.rename:EIO"` is honest only on calls whose name contains `Fs.rename`. |
| `skip` | `[]` | Attacks that can't happen here: an error, a twist or a kind of attack, such as `"Timeout"` or `"repeat"`. `"Fs.list:NotFound"` skips it only on calls whose name contains `Fs.list`. For power cuts, `"cut"` skips them all, and `"lose"`, `"lost"`, `"keep"`, `"tear"`, `"zero"` or `"gap"` one kind. |
| `target` | `""` | Attacks only calls whose name contains this, such as `"Fs.write"` or `"/orders.json"`. For code that makes too many calls to attack them all. |
| `only` | `""` | Replays one attack from a report. |
| `max_runs` | `10_000` | Stops there, and fails, if attacks are left. The report still has what was found. |
| `max_calls` | `1_000` | Traps when one run makes more calls, as an endless retry does. The trap names a function that says which limit it was. |

`skip` is for what can't happen at all. `honest` is for an error that can happen, but only when the call
really didn't. For a program that only uses local disks, use `honest: ["Fs.rename:EIO"]`: a rename that works
and still reports `EIO` is something for network disks.

Scenes can share one list. An entry that no call in a scene fits is fine if crip's own rivals use it:
`"Fs.stat:NotFound"` or `"Fs:NotFound"` in any scene, and just `"NotFound"` in one that uses `Fs`. One
that names a file, such as `"Fs.stat(/b):NotFound"`, needs that very call. For your own services crip can't
tell an unused name from a typo, so that fails.

Blood stops a test after 30 seconds, and then there is no report. `depth: 2` on a scene with many calls
can take longer: give `blood test` a `--timeout`, pick calls with `target`, or lower `max_runs`.

To see how much was tried when a test passes, print the report's first line and run
`blood test --show-output`:

```blood
let report = crip.assault("settings", .{}) { ... }
dbg(report.headline())
report.assert_survived()
// crip: settings: 4 calls, 7 attacks, 0 broke it
```

Reports group attacks that broke the same rule, and in long runs show only the calls around each attack.
Each finding's `calls` has them all. When many attacks broke a rule, those on calls in a row share a line, as in
`calls 28 to 43 in 42 ways`, and only the first few lines are shown. With `depth: 2`, an attack that includes a
shorter one already listed for the same rule is only counted. Power cuts come last. The report's `findings` has
every one, in the order they were tried.

The attack shown in full is the first one tried, and one attack comes before two. If that is a crash, the report
shows the middle one of the calls where a crash broke the rule, leaving out those before the work had changed
anything. Dying that early breaks many rules, but explains little.

Once an attack breaks a rule, crip tries nothing after it: no second attack, and no power cut. The
report then says `NOT TRIED`. So a small rule that breaks often can hide a worse one. Fix it, or check
the worst rule first, and run again.

`assert_survived` also fails when nothing was attacked, whether because no call went through a rival or
because `skip`, `target` and `depth` left nothing to try, when a rule was broken before any attack,
when attacks were left untried, when `honest` or `skip` has a name that looks like a typo, when `only`
names an attack the code no longer has a call for, and when a scene made different calls from one run to
the next. To check that last one, it makes the untouched run a second time at the end.

## If your code traps

A trap ends the test before there's a report. Make this the scene's first line, and the last one
printed is the attack that did it:

```blood
dbg(crip.Plot.plan())
```

## Blood's own services

Derive the rivals you need on an empty struct of yours, and provide them over a fake:

```blood
@derive(crip.EnvRival, crip.ProcessRival) struct Foe {}

test "settings never land in /" {
    provide { crip.Plot.Live } {
        crip.assault("settings", .{}) {
            provide { std.sys.Env.Test, Foe.Env } {
                std.sys.Env.Test.set("HOME", "/me")
                if settings_dir() == "/.app" { .Some("settings went to /") } else { .None }
            }
        }.assert_survived()
    }
}
```

Each derive writes a layer named after its service, so `crip.FsRival` on `Foe` writes `Foe.Fs`:

| Derive | What goes wrong |
|---|---|
| `EnvRival` | A variable is `unset` or `empty`, and stays so for the run. |
| `ProcessRival` | A program can't start, does nothing and exits 1 (`exit_1`), does everything and is `killed`, or runs but its result is lost. A process you signal is gone, or isn't yours. |
| `FsRival` | Files are missing or off limits. The disk fills up halfway through a write. Reads come up `short`. A change is made but reported failed. A failed flush can't be made good by flushing again. |
| `NetRival` | Connections are refused, reset halfway through a send, or `closed` early. Reads and writes come up `short`. Datagrams are `lost` or arrive twice. |
| `UnixRival` | A socket's path is taken, missing, off limits or unattended. |
| `StdioRival` | Output breaks or fills up. Input comes up `short` or is `closed` early. A terminal isn't one, or the reverse (`flipped`). |
| `ClockRival` | An hour goes missing between two readings (`pause`) or in a sleep (`oversleep`). The wall clock is `set_back` or `set_ahead`. |
| `RandomRival` | There is no randomness to give. |
| `DnsRival` | A name isn't found, the lookup fails, or the first address is dead (`dead_first`). |
| `PollRival` | A wait ends `early` with nothing ready. |
| `SignalsRival` | A signal is noticed late (`none`), but never lost. |
| `TtyRival` | The terminal isn't one, or has `zero` size. |
| `TlsRootsRival` | There are no root certificates, or they can't be read. |
| `CapsRival` | A system feature is missing (`no`) or switched off (`denied`). |
| `HostTelemetryRival` | The host reveals nothing (`no_signal`) or is throttling you (`throttled`). |
| `LogRival` | Logging is on when it was off, or the reverse (`flipped`). A span isn't recorded (`none`). |

- **Use fakes.** A lie about a real delete really deletes. If the code needs real folders, because it runs
  real programs, give each scene one of its own. Delete it and set it up again at the start of every run,
  before you provide the rival.
- A change that was made but reported failed (`lie` with `EIO`) is what a network disk does. On a local one
  it hardly happens, least of all when renaming or making a folder:
  `honest: ["Fs.rename:EIO", "Fs.make_dir_all:EIO"]` leaves those out.
- A bundle such as `std.sys.Host` can't share a `provide` with a layer that replaces part of it. Provide
  the bundle first, then the fakes and rivals in a second `provide` inside it.
- `MemFs` and `Random.Fixed` repeat the same temporary names and bytes. Under `FsRival` and `RandomRival`
  each call gets new ones, as it would for real, but the same in every run. If the scene itself fails without
  random bytes, use `skip: ["Random.bytes:EIO"]`.
- Errors are named by cause: `NotFound`, `ENOSPC`, `ECONNRESET`.
- Each call is attacked only in ways the real service allows. A program that ran is never `NotFound`,
  `Fs.read_at` is never short, and closing is never refused.
- A file that is there is never reported `NotFound`, nor is a new one in a folder that is there, nor a program
  that has already run in the scene. To have something else delete a file, use
  [`meanwhile`](#someone-else-at-work).
- `Fs.read_text` is `Malformed` for files that were there before, as people edit those in all kinds of
  programs, but not for text your code wrote through the rival in the same run. If the set-up wrote files that
  only your program ever changes, name them: `skip: ["Fs.read_text(/app/state.json):Malformed"]`.
- Calls on an open file show its path, as in `Fs.write_all(/etc/app)`, so `target` and `skip` can pick them by
  file. The path is the one it was opened with, even after a rename.
- A program's calls are named by their first plain word too, as in `Process.run_status(git) status`, so
  `target` and `skip` can pick one. A word right after an option isn't shown, as it can be a secret.
- Input that is `closed` looks just like its normal end. A program that reads until the end needs
  `skip: ["closed"]`.
- Giving the tested code a layer can make Blood refuse a borrowed path in it, such as
  `make_dir_all(path[0..i])`, with `view_escapes`. Add `.clone()`.
- `accept` finds nobody waiting only on a listener set not to wait with `Net.set_nonblocking`, through the
  rival.
- What can't be undone lasts: a reset connection stays dead until you close it, and lost time stays lost.
- A failed write of a whole buffer (`Fs.write_all`, `Fs.write_at`, `Net.send`, `Stdio.write_out`) either
  wrote nothing (`refuse`) or left its first half behind (`lie`). A crash can do either too.
- A crash can stop `Fs.remove_tree` partway. The folder itself goes last, so it is left with nothing in it
  (`crash:left0`), or with one of the first eight things that were (`crash:left1` and on), files before
  folders. Other leftovers aren't tried.
- `repeat` is only for `Net.send_to`. Nothing else here happens twice by itself.
- Short reads need a fake with `read_some_max` or `read_in_max`. `MemFs`, `SimFs` and `Stdio.Capture`
  have them.

No permissions are needed, except that `CapsRival` and `HostTelemetryRival` need this in your
`package.blood`, because Blood counts those two services as foreign code:

```blood
ffi: .Some { value: Ffi { symbols: [] } }
```

Some of Blood's helpers skip the service and ask for a private permit that no rival can pass on.
`std.sys.run_bytes`, `spawn_io` and the others that start programs without `run_status` fail `Denied`
under a `ProcessRival` layer, and file watchers are off under an `FsRival` one. `run_capture_batch`
isn't attacked either: in the scene, run the commands one at a time with `run_status`.

There is no ready-made fake for programs. Write one that answers by command:

```blood
priv layer Programs: std.sys.Process {
    fn run_status(cmd: std.sys.Command) -> std.sys.Output fails { std.sys.IoError } {
        let out = if cmd.program == "git" && cmd.args[0] == "status" { " M notes.txt\n" } else { "" }
        std.sys.Output { status: .Code { code: 0 }, stdout: out, stderr: "" }
    }
    fn self_path() -> str fails { std.sys.IoError } { "/bin/me" }
    fn pid() -> u32 { 7 }
    fn kill(_pid: u64, _sig: i32) fails { std.os.Errno } {}
    fn ignore_sigpipe() {}
    fn exit(_code: u8) {}
}
```

Provide the rival after it. `ProcessRival` knows only what any program can
do. What one program does wrong, such as printing a warning and half its answer and still exiting 0, is
yours to add, in a layer between the rival and your code:

```blood
priv layer Quiet: std.sys.Process needs { std.sys.Process, crip.Plot } {
    fn run_status(cmd: std.sys.Command) -> std.sys.Output fails { std.sys.IoError } {
        let out = std.sys.Process.run_status(cmd)?
        match crip.Plot.order("${cmd.program} ${cmd.args[0]}", .{ twist: ["partial"] }) {
            .Twist { .. } => std.sys.Output { status: out.status, stdout: "", stderr: "warning: could not read everything" },
            _ => out,
        }
    }
    ..
}
```

The name given to `order` is yours too. Leave secrets and temporary paths out of it.

Many programs fail halfway through the file they write. In the fake, write that file with `crip.run_writing`:

```blood
priv layer Encoder: std.sys.Process needs { std.sys.Process, std.sys.Fs, crip.Plot } {
    fn run_status(cmd: std.sys.Command) -> std.sys.Output fails { std.sys.IoError } {
        if cmd.program != "encoder" { return std.sys.Process.run_status(cmd)? }
        crip.run_writing(cmd, cmd.args[0], b"new movie")?
    }
    ..
}

crip.assault("movie", .{}) {
    provide { std.sys.MemFs, Programs, Encoder } {
        std.sys.Fs.write("/movie", b"old movie") ?? ()
        let made = provide { Foe.Fs, Foe.Process } { make_movie("/movie") }
        if crip.Plot.untouched() && !made { return .Some("the untouched run made no movie") }
        crip.Plot.restart()
        crip.Plot.truce()
        let text = std.sys.Fs.read_text("/movie") ?? "nothing"
        if text == "old movie" || text == "new movie" { .None } else { .Some("the movie is \"$text\"") }
    }
}.assert_survived()
```

Say `make_movie` has the encoder write straight over the old movie:

```text
crip: movie: 3 calls, 10 attacks, 3 broke it
  BROKEN: the movie is "new "
    call 1  Process.run_status(encoder)
    call 2  Process.writes(/movie)  <- stopped halfway: half of the file was written, then it exited 1
    call 3  restart
    replay with only: "2:twist:half_exit_1"
    also broken by: "2:twist:half_killed"  Process.writes(/movie)
    also broken by: "2:crash:left0"  Process.writes(/movie)
```

- The program leaves the first half of the file, then exits 1 (`half_exit_1`) or is killed (`half_killed`). If the
  command has a time limit, it can also run out of time there (`half_timed_out`). The last attack above is your own
  program crashing at that moment.
- Provide the rivals in a second `provide` inside, as here. In the same one, whatever the order, the fake's own
  writes count as your program's and are attacked too. A crash halfway then leaves no part of the file, though the
  report says so.
- `std.sys.which` finds a program on `MemFs` if there is a file by that name on the `PATH`. `MemFs` keeps no
  permissions, so code that checks them itself finds nothing that can be run. Put a layer over it that says so,
  for each look your code uses:

```blood
priv layer Runnable: std.sys.Fs needs { std.sys.Fs } {
    fn stat(path: str) -> std.sys.Stat fails { std.sys.IoError } {
        std.sys.Stat { mode: 0o755, ..std.sys.Fs.stat(path)? }
    }
    ..
}
```

## Databases and HTTP

Rivals for `sql.Db` and `http.Client` go on an empty function that names the service and its error.
crip doesn't depend on either package, so your project needs only the ones it already uses:

```blood
@derive(crip.SqlRival, crip.HttpRival)
priv fn foe() needs { sql.Db, http.Client } fails { sql.Error, http.ClientError } {}

test "a payment tried twice is paid once" {
    provide { crip.Plot.Live } {
        crip.assault("payment", .{ depth: 2 }) {
            provide { std.sys.Clock.Fixed, sql.sqlite.Memory } {
                sql.exec_script(TABLES) ?? ()
                provide { foe.Db } {
                    pay_once("t1") ?? ()
                    crip.Plot.truce()
                    audit()
                }
            }
        }.assert_survived()
    }
}
```

| Derive | What goes wrong |
|---|---|
| `SqlRival` | The database is busy, slow or gone. A commit works but its reply is lost. A batch stops halfway (`lie` with `Busy`). After `Connection` or `Timeout`, a transaction answers `Transaction` until it is rolled back. |
| `HttpRival` | The server can't be reached. It carries out the request but its reply is lost. A body comes in small pieces (`short`) or breaks off. In a batch, the first request fails alone. |

- The function can name just one service, with just that derive. `blood lint` may advise that its
  `needs` and `fails` are unused.
- A lost reply to a `GET`, a query, or a statement inside a transaction isn't tried, since nothing
  would have changed.
- `HttpRival` never makes up a reply. Script a 503 with `http.Client.Stub`.
- To check a layer that retries, such as `http.Client.Retry`, provide it after the rival.

`examples/orders` has a payment and a card charge, each written naively and safely.

## Services you don't own

For any other package's service, write the rival by hand:

```blood
priv layer Mail.Rival: post.Mail needs { post.Mail, crip.Plot } {
    fn unread(user: str) -> Option<u64> {
        match crip.Plot.order("Mail.unread", .{ twist: ["unknown"] }) {
            .Twist { .. } => .None,
            _ => post.Mail.unread(user),
        }
    }
    ..
}
```

The same goes for a service of your own that answers with an error code and declares no errors, as one in
front of C code often does. The derive can't know which answer means failure, so say it:

```blood
priv layer Device.Rival: Device needs { Device, crip.Plot } {
    fn flush(fd: i32) -> i32 {
        if crip.Plot.order("Device.flush", .{ refuse: ["EIO"] }) is .Refuse { .. } { -1 } else { Device.flush(fd) }
    }
    ..
}
```

`Moves` lists what the real service could do, as `refuse`, `lie`, `twist` and `repeat`. `spared` names
errors left out of `refuse` this time, so that a `skip` naming one isn't called unknown. The number in
`.Refuse { fault }`, `.Lie { fault }` or `.Twist { twist }` is a position in the matching list. List an
error under `lie` only if the call can have happened anyway: a program that ran can't then be `NotFound`.
When an answer can't change during a run, ask with `crip.Plot.order_once`.

A crash or an outage arrives as `.Refuse`, so a rival needs nothing more for them. Three more moves make
crashes truer. `half` names the lie that leaves the call half done. `left: 3` offers three ways to leave it
partly done, which arrive as `.Lie`, numbered on from those in `lie`. `drop: true` lets a call with no answer
and no errors be left out, which arrives as `.Drop`.

For slow networks and partitions, use Blood's own `SimNet`. It simulates the whole network, where crip
attacks one call at a time. You can put a rival over it.

## Limits

- It finds broken rules, not all bugs. A rule you don't write can't break.
- It makes things fail. It doesn't send hostile input, such as a path with `..` in it or a reply made to do
  harm. Look for those by reading the code, and with plain tests.
- Two people are only interleaved between calls, and only by [`meanwhile`](#someone-else-at-work).
- Scenes must make the same calls every run: no threads, real clock or outside state.
- There are no rivals for `Tasks`, `Gen`, extern services or the test and simulation controls. To attack
  code that calls C, put a plain service of your own in front of the extern one, with the errors it can
  report, and derive `crip.Rival` on that. If it answers with codes, write [its rival](#services-you-dont-own)
  by hand. What the C code does inside is out of reach. Test that from outside, such as with a proxy that cuts
  the connection to a database.
- A finding is about a fake. Before you report one to someone else, show it without crip. For a full disk, run
  this on Linux, and point the program at `/mnt`:
  `unshare -Urm sh -c 'mount -t tmpfs -o size=64k tmpfs /mnt && exec sh'`
- Tests run on the native engine (the default), not `--engine vm`, so `--fuzz` doesn't work with it.
- `repeat` skips operations with a `mut` parameter. `lie` and `repeat` skip ones that return a linear
  value, and `repeat` skips ones that take one.
- The derive refuses, by name, errors holding refined types, arrays or other things it can't build.
