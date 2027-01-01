# Runtime filter operators

The operators `filter(...)` takes, by column type (`SKILL.md`, _Runtime clauses_). An operator the column's type doesn't take fails to compile.

| Column type | Operators                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| string      | `=`, `!=`, `contains`, `does-not-contain`, `starts-with`, `ends-with`, `is-empty`, `not-empty`, `is-null`, `not-null` |
| number      | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `is-null`, `not-null`                                                     |
| date        | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `time-interval`, `is-null`, `not-null`                                    |
| boolean     | `=`, `is-null`, `not-null`                                                                                            |
