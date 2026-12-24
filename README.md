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

> Early and experimental. Built and tested with Blood 0.0.21 on Linux x86-64 only.

## Install

In your project:

```sh
blood pkg add github:drj613/crip@v0.3.0
```

It needs no capabilities. To try the examples here, clone this repository and run `blood pkg fetch`,
then `blood test`.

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
  reported as `DRIFTED`.

After a truce, calls aren't attacked, so it's also the place to ask for the work again. A failure should
never leave something behind that blocks every later try, such as a temporary file or a held lock:

```blood
crip.Plot.truce()
if (try save_settings("newer")) is .Err(_) { return .Some("can never save again") }
```

`examples/checkout` is the whole thing, with a buggy checkout and a fixed one.

## The attacks

| Attack | What happens | What it catches |
|---|---|---|
| `refuse` | The call never runs and reports an error. Tried once per declared error. | Missing or wrong error handling |
| `lie` | The call runs, then reports an error anyway, like a lost reply. | Retries that do the work twice |
| `twist` | The caller gets a legal answer that's easy to forget, such as an unset variable or a short read. | Assumptions about the happy path |
| `repeat` | The call runs twice and answers once, like a duplicate delivery. | Operations that aren't safe to repeat |
| `outage` | A refused call's error lasts, so trying again fails too. If it means the whole service is in trouble, so do its other calls. | Retries that give up badly, and cleanup that needs the service that failed |
| `crash` | The program dies at the call. Nothing more runs, not even cleanup, until the scene restarts it. | Work left half done, and recovery that can't pick it up |

Error fields are filled from the call's own arguments when the name and type match, else with zeros,
empty strings and lists, or an enum's first variant.

An outage is tried only after the single refusal broke nothing and a later call could tell the
difference. It ends at a restart, at the truce, or after failing 100 calls, so code that retries until it
works isn't stuck. How far it reaches depends on the error's name:

- `Timeout`, `Busy`, `Connection`, `Unavailable`, `Offline`, `EIO`, `ENOSPC` and others like them stop
  every call to the service that can report them.
- Most others, such as `Denied` or `Declined`, stop only the same call: being refused one file says
  nothing about the next.
- `NotFound`, `Exists` and others about what was asked for never last.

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
crip: settings: 5 calls, 17 attacks, 3 broke it
  BROKEN: settings are ""
    call 1  Fs.read_text(/etc/app)
    call 2  Fs.open(/etc/app)
    call 3  Fs.write_all  <- crashed: nothing runs until the restart
    call 4  Fs.close
    call 5  Fs.open(/etc/app)  <- never ran
    call 6  restart
    replay with only: "3:crash"
    also broken by: "3:outage:ENOSPC"  Fs.write_all
```

Writing a second file and renaming it over the first survives them all.

- Restart in every run, crashed or not. Put any recovery your program does on startup after it, and
  before the truce if you want that attacked as well.
- Your code sees a crash as an error from every call, and what it answers then means nothing. For a rule
  like "it said saved, so it's there", check `!crip.Plot.crashed()` first.
- Calls that can't fail but do answer something still run after a crash, and so does closing.
- A program that loops for as long as every call fails traps after 100,000 calls. Skip `"crash"` for it.
- Memory outlives the crash. Give your recovery fresh layers for anything that wouldn't.
- With `depth: 2` and a second `restart()`, the recovery is crashed too.
- `MemFs` keeps every write, as a disk does when only the program dies. To cut the power instead, use
  Blood's `SimDisk` and `SimFs`, and call `std.sim.Disk.crash(seed)` after the restart: writes that
  weren't flushed are lost or torn. The seed picks what is lost, and any one seed may lose nothing that
  matters, so run the whole assault in a loop over at least 32 of them.

## Options

| Option | Default | Effect |
|---|---|---|
| `depth` | `1` | Calls attacked per run. `2` also attacks your recovery, such as the retry. |
| `honest` | `[]` | Errors never used to lie. A `Declined` payment really wasn't taken; a `Timeout` may have been. |
| `skip` | `[]` | Attacks that can't happen here: an error, a twist or a kind of attack, such as `"Timeout"` or `"repeat"`. `"Fs.list:NotFound"` skips it only on calls whose name contains `Fs.list`. |
| `target` | `""` | Attacks only calls whose name contains this, such as `"Fs.write"` or `"/orders.json"`. For code that makes too many calls to attack them all. |
| `only` | `""` | Replays one attack from a report. |
| `max_runs` | `10_000` | Stops there, and fails, if attacks are left. |
| `max_calls` | `1_000` | Traps when one run makes more calls, as an endless retry does. |

To see how much was tried when a test passes, wrap the assault in `dbg` and run
`blood test --show-output`:

```blood
dbg(crip.assault("settings", .{}) { ... }).assert_survived()
// crip: settings: 5 calls, 13 attacks, 0 broke it
```

Reports group attacks that broke the same rule, and in long runs show only the calls around each attack.
Each finding's `calls` has them all.

`assert_survived` also fails when nothing was attacked, when a rule was broken before any attack,
when attacks were left untried, when `honest` or `skip` names something no call can report, when `only`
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
| `FsRival` | Files are missing or off limits. The disk fills up halfway through a write. Reads come up `short`. A change is made but reported failed. |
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

- **Use fakes only.** A lie about a real delete really deletes.
- A bundle such as `std.sys.Host` can't share a `provide` with a layer that replaces part of it. Provide
  the bundle first, then the fakes and rivals in a second `provide` inside it.
- `MemFs` and `Random.Fixed` repeat the same temporary names and bytes. Under `FsRival` and `RandomRival`
  each call gets new ones, as it would for real.
- Errors are named by cause: `NotFound`, `ENOSPC`, `ECONNRESET`.
- Each call is attacked only in ways the real service allows. A program that ran is never `NotFound`,
  `Fs.read_at` is never short, and closing is never refused.
- What can't be undone lasts: a reset connection stays dead until you close it, and lost time stays lost.
- A failed write of a whole buffer (`Fs.write_all`, `Fs.write_at`, `Net.send`, `Stdio.write_out`) either
  wrote nothing (`refuse`) or left its first half behind (`lie`). A crash can do either too.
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
under a `ProcessRival` layer, and file watchers are off under an `FsRival` one.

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

`Moves` lists what the real service could do, as `refuse`, `lie`, `twist` and `repeat`. The number in
`.Refuse { fault }`, `.Lie { fault }` or `.Twist { twist }` is a position in the matching list. List an
error under `lie` only if the call can have happened anyway: a program that ran can't then be `NotFound`.
When an answer can't change during a run, ask with `crip.Plot.order_once`.

A crash or an outage arrives as `.Refuse`, so a rival needs nothing more for them. Two more moves make
crashes truer: `half` names the lie that leaves the call half done, and `drop: true` lets a call with no
answer and no errors be left out, which arrives as `.Drop`.

For slow networks and partitions, use Blood's own `SimNet`. It simulates the whole network, where crip
attacks one call at a time. You can put a rival over it.

## Limits

- It finds broken rules, not all bugs. A rule you don't write can't break.
- Scenes must make the same calls every run: no threads, real clock or outside state.
- There are no rivals for `Tasks`, `Gen`, extern services or the test and simulation controls.
- Tests run on the native engine (the default), not `--engine vm`, so `--fuzz` doesn't work with it.
- `repeat` skips operations with a `mut` parameter. `lie` and `repeat` skip ones that return a linear
  value, and `repeat` skips ones that take one.
- The derive refuses, by name, errors holding refined types, arrays or other things it can't build.
