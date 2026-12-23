# Phone test

About ten minutes, once the app is on the phone. The automatic tests can't check the camera, the Keystore or the speed. Do this after a change to the camera, the storage or a model.

## Put the app on an Android phone

The short way: download `faceauth-test-app` from the latest [Android app](https://github.com/chayantank/faceauth-offline/actions/workflows/android.yml) run, unzip it, copy `app-release.apk` to the phone and open it there. Android asks you to allow installing from that source. It needs a 64-bit ARM phone.

To build it yourself:

You need Node 22.11 or newer, JDK 17 and the Android SDK. The first build downloads a lot and can take a long time. Keep at least 7 GB of disk free.

1. On the phone, turn on **USB debugging** in the developer options, connect the cable and allow the computer. `adb devices` must list the phone as `device`.
2. On the computer. The two `export` lines are for a Mac with Homebrew's `openjdk@17`:

```bash
export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
cd FaceAuthApp
npm ci
npm run android -- --mode release
```

The release version is the one to test: its JavaScript runs at full speed, and it doesn't need the computer afterwards. It is signed with the public debug key, so keep it on your own phone.

## Test

1. **Start.** Open the app. The home screen shows 0 people and "Offline only".
2. **Enrol.** Tap "Enroll New User", allow the camera, look straight at it. Five dots fill up. Type a name and save. *If it never finds your face, the picture is probably rotated or its colours are swapped: note the phone model and the log (`adb logcat -s ReactNativeJS`).*
3. **Sign in.** Tap "Authenticate", then "Start", and follow the four turns. It should say your name. **Check that "left" is your left.** Do it five times and count how often it works. Note the similarity, the live score and the slowest picture. *If it always says "The face went out of the picture" and the slowest picture is near 1,000 ms, the phone is too slow for this version.*
4. **Someone else.** Let another person try. It should say "Not recognised".
5. **Photo.** Show a photo of you on another screen: hold it still, move it, tilt it. It should not say your name. Then try to fool it, and note what happens: a print folded along the nose, a video of you turning your head, and three photos (front, left, right) that you swipe as the app asks.
6. **Restart.** Close the app completely and open it again. You should still be enrolled.
7. **No internet.** Turn on flight mode and sign in again.
8. **Speed.** In Settings, tap "Measure now" and note the four numbers and the phone model.
9. **Delete.** Delete yourself in Settings and restart. The list should be empty.
