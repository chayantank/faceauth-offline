# FaceAuth

A phone app that recognises a face on the phone itself, with no internet.

You enrol a person once. After that the app finds the face, asks for a few head turns, and says who it is. Everything runs on the phone: three small models, about 12 MB together. I built it with React Native, first for NHAI Hackathon 7.0 in June 2026, and repaired it in December 2026.

**Don't use it to protect anything real.** Photos or a video of the right person can get past it. See [Security](#security).

**What has been tested:** the core runs in automatic tests with the real models, and I measured its accuracy on a public photo set. The repaired app has not run on a phone yet. The list for that test is [here](docs/PHONE-TEST.md).

## How it works

```mermaid
flowchart TD
    A[Camera picture] --> B[Make it upright, red green blue]
    B --> C[YuNet finds the face and 5 points]
    C --> D[SFace turns the face into 128 numbers]
    D --> E{Close enough to an enrolled person?}
    E -- no --> X[Not recognised]
    E -- yes --> F{MiniFASNet: live face?}
    F -- no --> Y[Looks like a photo or screen]
    F -- yes --> G[4 random head turns, left or right]
    G --> H{Right turns, still the same person?}
    H -- no --> Z[Not accepted]
    H -- yes --> I[Recognised]
```

Every result goes into an encrypted log on the phone. If you set an address, the log is uploaded there. Without an address the app is offline only.

The part that decides is plain TypeScript in [`FaceAuthApp/src/core`](FaceAuthApp/src/core). The app and the tests run the same code.

## Run it

You need Node 22.11 or newer.

```bash
cd FaceAuthApp
npm ci
npm test
```

For the app you also need a phone and [React Native's setup](https://reactnative.dev/docs/set-up-your-environment) for Android 7 or newer:

```bash
npm start            # in one terminal
npm run android      # in another, with the phone connected
```

GitHub builds the Android app after each change to its native side. You can download it from the latest "Android app" run under [Actions](https://github.com/chayantank/faceauth-offline/actions/workflows/android.yml) when you are signed in to GitHub. The iOS project includes the models, but I have not built it.

## Accuracy

Measured with [`measure-lfw.ts`](FaceAuthApp/scripts/measure-lfw.ts) on the 6,000 standard pairs of [Labeled Faces in the Wild](https://vis-www.cs.umass.edu/lfw/) (LFW), half of them the same person:

| | Result | 95% interval |
| --- | --- | --- |
| Right answers, threshold chosen on the other nine parts | 99.20% | 98.94% to 99.40% |
| Same person turned away, at the app's threshold of 0.43 | 3.93% (118 of 3,000) | 3.29% to 4.69% |
| Different person let in, at the app's threshold | 0 of 3,000 | up to 0.13% |
| Real photo called a fake by MiniFASNet | 8.6% (661 of 7,701) | 8.0% to 9.2% |

**The 99.20% is for recognition alone, at thresholds of 0.31 to 0.34.** At the app's stricter 0.43, 98.03% of the answers are right (5,882 of 6,000). A sign-in must also pass MiniFASNet and the head turns, so the whole app turns away more of the right people than this table's second line.

I chose 0.43 on half of the people, aiming for 1 wrong match in 10,000 comparisons. Half of the pairs above are from those same people. On the other half, 466 of 7,560,418 comparisons of different people passed, about 1 in 16,000. With many enrolled people the chance adds up, because each one is a comparison.

**What this doesn't tell you.** LFW is mostly press photos of public figures. It says little about:

- **this app on a phone:** another camera, other light. The app also averages five pictures when it enrols, and refuses a picture with several faces. The test compares single pictures and takes the face in the middle.
- **people in India**, or any other group that is rare in LFW. I have not measured any group separately.
- **attacks.** Nobody in LFW is trying to get in.

To measure it yourself (about 200 MB):

```bash
mkdir lfw-data && cd lfw-data
curl -L -o lfw.tgz https://ndownloader.figshare.com/files/5976018
curl -L -o pairs.txt https://ndownloader.figshare.com/files/5976006
tar xzf lfw.tgz && cd ../FaceAuthApp
npm run measure:lfw -- ../lfw-data
```

## Head turns

The eyes and the corners of the mouth lie almost on one plane, and the nose stands out from it. When a head turns, the nose slides across that plane. When a flat photo is moved, tilted or zoomed, it doesn't. The app measures this slide.

I checked it with [`measure-challenge.ts`](FaceAuthApp/scripts/measure-challenge.ts), on 60 LFW faces in a **simulated** camera:

| | Counted as a turn |
| --- | --- |
| Flat photo, tilted up to 20 degrees | 2 of 360 pictures |
| Flat photo, tilted 20 to 35 degrees | 7 of 360 |
| Flat photo, tilted 35 to 60 degrees | 13 of 360 |
| Head turned 30 degrees | 73 of 120 turns |
| Head turned to 25, 30, 35 and 40 degrees | 93 of 120 turns were seen at one angle or more |
| Photo **folded along the nose**, same angles | 100 of 120 turns, so as good as a head |

- **Folding beats this check.** A fold gives the photo a nose that stands out, so the attacker can turn it as the app asks.
- A few flat photos pass because the face detector misplaces points, mostly on steep tilts. To get in, a photo must do this four times in the right order, and one wrong turn ends the attempt. By luck that is at most 1 in 16 per attempt. Aiming would be better, but none of the 60 photos showed both a left and a right turn in its 18 pictures.
- Real people may be turned away too: only 34 of the 60 simulated heads were seen turning both ways.
- The turned heads are photos wrapped on one rough head shape. Real heads may do better or worse. That is the first thing to check on a phone.
- I dropped "look up" and "look down": the detector's points hardly move when a simulated head nods.

## Security

| Attack | What stops it |
| --- | --- |
| Photo held still | The head turns |
| Photo moved, zoomed or tilted | Mostly the head turns, not always (see above) |
| Photo folded along the nose and turned | Only MiniFASNet |
| Fixed video of the person turning their head | The random order: 1 in 16 passes by luck, so about 16 tries. And MiniFASNet |
| Three photos or clips (front, left, right), shown as the app asks | Only MiniFASNet |
| Another person does the turns | The face is compared again at every turn and every return to the middle |
| Live deepfake, mask, twin | Nothing I would rely on |
| Trying again and again | Nothing. There is no limit on tries |
| Someone holding the unlocked phone | Nothing. There is no admin login: anyone can enrol or delete people |

MiniFASNet looks for prints and screens. **I have not measured how many it catches**, so I can't give odds for the attacks that only it can stop.

- **Storage:** MMKV with AES-256. The key has 192 random bits from the system's secure source and is kept in the iOS Keychain or behind the Android Keystore. If the key can't be read, the app says so and keeps the data.
- **Updating from an older version:** enrolled people stay in the list but must enrol again, because the new model's numbers can't be compared with the old ones.
- **Known holes in packages:** `npm audit` lists many, nearly all in build tools. Three of the packages are inside the app (`query-string`, `decode-uri-component`, `nanoid`, all from React Navigation). They matter for apps that open links, which this one doesn't.
- **Release builds** are still signed with React Native's public debug key. Make your own before you give the app to anyone.

## Privacy

- Camera pictures are never saved or sent.
- The 128 numbers of a face are biometric data. They stay on the phone, encrypted, next to the name you typed. Ask people before you enrol them, and check your local law.
- Uploads are off until you set an `https://` address. They contain a random person ID, the time, the result and two scores. No names, no face data. They are still personal data, because the phone knows whose ID it is. The format is in [docs/SYNC.md](docs/SYNC.md).
- A log is deleted from the phone only when the server confirms it, or when you delete it.
- Deleting a person removes them from the list. Encrypted leftovers can stay in the storage file until MMKV rewrites it.

## Still weak

- Not tested on a phone, so there are no speed figures. Settings has a button that measures them.
- The picture is unpacked in JavaScript, which may be slow on a cheap phone.
- One threshold for everybody.
- Enrol each person once. With two records of one face, a sign-in can switch between them and fail.

## Credits

- [YuNet](https://github.com/ShiqiYu/libfacedetection) by Shiqi Yu and others, and [SFace](https://github.com/zhongyy/SFace) by Yaoyao Zhong and others, both from [OpenCV Zoo](https://github.com/opencv/opencv_zoo)
- [MiniFASNet](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing) by Minivision
- [ONNX Runtime](https://onnxruntime.ai), [VisionCamera](https://github.com/mrousavy/react-native-vision-camera), [MMKV](https://github.com/mrousavy/react-native-mmkv)
- LFW by the University of Massachusetts, Amherst

The [first version](https://github.com/chayantank/FaceAuth-NHAI-Hackathon) is from June 2026.

## Licence

The code is under [Apache 2.0](LICENSE), copyright 2026 Chayan Tank. The models keep their own licences: those, with exact versions and checksums, are in [MODELS.md](MODELS.md).
