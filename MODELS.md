# Models

The app includes three models. I trained none of them. All three licences allow copying and commercial use, but see "What the licences don't settle". Their texts are next to the models and are part of the app.

| File in `FaceAuthApp/assets/models` | What it does | Licence | Bytes |
| --- | --- | --- | --- |
| `face_detection_yunet_2026may.onnx` | Finds faces and five points on each | MIT, copyright 2020 Shiqi Yu | 229,738 |
| `face_recognition_sface_2021dec_int8.onnx` | Turns a face into 128 numbers | Apache 2.0 | 9,896,933 |
| `minifasnet_v2.onnx` | Guesses whether it sees a live face, a print or a screen | Apache 2.0 | 1,812,485 |

## Where they come from

**YuNet**, from [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet), unchanged. Its authors trained it on WIDER FACE.

```
SHA-256 ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0
```

**SFace**, the 8-bit version from [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface), unchanged. The method is by Zhong and others ([paper](https://ieeexplore.ieee.org/document/9318547)).

```
SHA-256 2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a
```

**MiniFASNetV2**, from [Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/tree/b6d5f04ad78778917853b25c778acef6d5626d15) by Minivision. I converted `2.7_80x80_MiniFASNetV2.pth` to ONNX with [`model_prep/convert_minifasnet.py`](model_prep/convert_minifasnet.py). The weights are the same. On three random inputs, its answers differ by less than 0.00000001 from an ONNX version that someone else had made.

```
SHA-256 of the original  a5eb02e1843f19b5386b953cc4c9f011c3f985d0ee2bb9819eea9a142099bec0
SHA-256 of the ONNX file daba12a3d5aa82abec209a3ac19637e8f789b961e049febfd3999e30fc1d5a2f
```

## What the licences don't settle

A model's licence doesn't say whether its makers were allowed to use the training photos.

- **YuNet:** the photos of WIDER FACE were collected from the web. Its [dataset page](https://huggingface.co/datasets/CUHK-CSE/wider_face) gives the licence CC BY-NC-ND 4.0, which excludes commercial use.
- **SFace:** the [original code](https://github.com/zhongyy/SFace) has no licence. The Apache 2.0 licence comes with OpenCV Zoo's copy, which says that one of the authors contributed it. The paper trains on CASIA-WebFace, VGGFace2 and MS-Celeb-1M, which are photos of people collected from the web. OpenCV Zoo doesn't say which of them this file was trained on. Microsoft withdrew MS-Celeb-1M in 2019. Get advice before you use this in a product.
- **MiniFASNetV2:** the makers don't say what it was trained on.

## What each model takes

| | YuNet | SFace | MiniFASNetV2 |
| --- | --- | --- | --- |
| Input | Longer side 320, sides in multiples of 32 | 112 x 112 | 80 x 80 |
| Colours | BGR, 0 to 255 | RGB, 0 to 255 | BGR, 0 to 255 |
| Face | Whole picture | Turned and scaled so eyes, nose and mouth sit at fixed points | Face box made 2.7 times larger |
| Output | Boxes, points, scores | 128 numbers, compared by cosine similarity | Three shares; the second is "live" |

## Before December 2026

The [first version](https://github.com/chayantank/FaceAuth-NHAI-Hackathon), from June 2026, used two InsightFace models. InsightFace allows its models only for [non-commercial research](https://github.com/deepinsight/insightface/tree/master/model_zoo), so this repo starts without them and without that history.
