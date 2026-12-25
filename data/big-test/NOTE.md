# Read this before you use a number from this folder

These files are kept as they were handed over. They are not a result of the app.

The numbers for "the app" in `RESULTS.json`, `RESULTS.md`, `CHECK.md`, `EXTRA.json` and `test_points.csv` came from a rewrite of the app in Python. It blends the five current points in another way and starts its square to the east instead of the north. `node scripts/big_test_compare.ts` shows the difference: none of the 24 reference cases agrees within 0.05 km. The numbers for the last seen point also belong to that rewrite, because of the other square.

The app's own result on the same drifts is in [`data/big-test-2022/result.json`](../big-test-2022/result.json), made by `node scripts/big_test_2022.ts`.

The next method was measured with separate code. A gain of the next method "over the app" from this folder is a gain over the rewrite, so it may not be quoted as a gain over the app.
