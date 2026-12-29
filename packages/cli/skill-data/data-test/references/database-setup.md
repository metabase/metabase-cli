# A database set up for data tests

<!-- requires: dataTestsNeedWritableConnection -->

No test runs on a database that uses database routing, and an action test also needs the database's connections set up for it. The server checks the setup when it saves a test, when an update or a revert changes the entity, `inputs`, `expectations`, `now` or `parameters`, and on every run, alone or in a suite. Each refusal is a 422 whose code the test's type prefixes, such as `action-test.shared-write-login`:

| Code                     | Meaning                                                                                           | Fix                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `shared-write-login`     | The database has no writable connection, or one whose details all match the default connection's. | An admin adds a writable connection with a login of its own in the database's settings (premium feature `writable_connection`). |
| `writable-default-login` | The default connection's login may insert, update or delete on a table; the message names some.   | An admin connects the database with a login that may change no table but a temporary one.                                       |
| `privilege-check-failed` | The server could not read the default login's table privileges, or took more than 30 seconds to.  | Read the message. A run refused for it is recorded with the status `error`.                                                     |
| `routing-database`       | The database is a router or a destination of database routing.                                    | Test an entity on a database without routing.                                                                                   |

The first three codes refuse an action test. Some servers refuse a test of any other type with them too, and the fix is the same.

A database with a workspace schema is refused for none of these but `routing-database`. Only a database whose driver lists table privileges, such as Postgres, is checked for `writable-default-login`.

`mb test get --full` shows a test's database check before any run: `database_refusal` is `null`, or the refusal that every run of the test gets from how its database is set up, and then `can_run` is `false`. This check does not read the default login's privileges, so a run can still be refused for `writable-default-login`. A suite run reports a member refused for any of these as `refused`, with its `error_code` and `message`.

A `database_refusal` holds the refusal's `message`, `error_code` and `database_id`.

<!-- /requires -->
