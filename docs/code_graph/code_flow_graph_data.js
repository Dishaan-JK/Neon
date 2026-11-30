// English-only interactive flow map for the current Form Coach source tree.
var DIAGRAMS = {
  "_projectTitle": "Form Coach — Code Flow",
  "runtime_flow": {
    "title": "Runtime Flow — Streamlit to Browser Video",
    "sub": "Startup → WebRTC frame callback → pose and exercise tracking → annotated video return",
    "navLabel": "Runtime flow",
    "navSub": "Page startup to frame return",
    "NODES": [
      {
        "id": "App",
        "label": "app.py",
        "type": "entry",
        "x": 30,
        "y": 60,
        "w": 300,
        "sections": [
          {
            "title": "Top-level app stages",
            "attrs": [
              {
                "id": "App.prepare_model",
                "name": "ensure_model()",
                "desc": "Returns the pinned model or downloads, verifies, and atomically installs it.",
                "detail": "The connected nodes show the ordered calls and data path.",
                "sig": "app.py top-level stage -> Path"
              },
              {
                "id": "App.create_detector",
                "name": "PoseDetector(model_path)",
                "desc": "Creates or reuses the session pose detector after the model is ready.",
                "sig": "app.py top-level stage -> PoseDetector"
              },
              {
                "id": "App.create_processor",
                "name": "WorkoutProcessor(...)",
                "desc": "Creates the per-exercise session processor and stores its detector and thresholds.",
                "sig": "app.py top-level stage -> WorkoutProcessor"
              },
              {
                "id": "App.ice",
                "name": "build_ice_servers(...)",
                "desc": "Builds STUN/TURN settings from the deployment environment.",
                "sig": "app.py top-level stage -> list[ICE server]"
              },
              {
                "id": "App.register_callback",
                "name": "webrtc_streamer(...)",
                "desc": "Requests browser video and registers the processor as the frame callback.",
                "detail": "The connected nodes show the ordered calls and data path.",
                "sig": "app.py top-level stage -> WebRTC context"
              },
              {
                "id": "App.reset",
                "name": "processor.reset()",
                "desc": "Clears the selected workout state when the user presses Reset reps.",
                "sig": "Streamlit button handler → None"
              }
            ]
          }
        ]
      },
      {
        "id": "Asset",
        "label": "model_asset.py",
        "type": "module",
        "x": 370,
        "y": 60,
        "w": 280,
        "sections": [
          {
            "title": "Integrity validation",
            "attrs": [
              {
                "id": "Asset.valid",
                "name": "is_valid_model(path)",
                "desc": "Requires an existing file, minimum size, and the pinned SHA-256 digest."
              },
              {
                "id": "Asset.hash",
                "name": "sha256_file(path)",
                "desc": "Computes the model digest in fixed-size chunks."
              }
            ]
          }
        ]
      },
      {
        "id": "Pose",
        "label": "pose.py",
        "type": "module",
        "x": 370,
        "y": 270,
        "w": 300,
        "sections": [
          {
            "title": "Model and tracking",
            "attrs": [
              {
                "id": "Pose.ensure",
                "name": "ensure_model()",
                "desc": "Returns the pinned model or downloads, verifies, and atomically installs it."
              },
              {
                "id": "Pose.detector_init",
                "name": "PoseDetector.__init__()",
                "desc": "Creates the one-person video landmarker, inference lock, and close finalizer."
              },
              {
                "id": "Pose.detect",
                "name": "PoseDetector.detect(rgb_frame)",
                "desc": "Runs timestamped video inference and returns the first detected pose."
              },
              {
                "id": "Pose.smooth",
                "name": "LandmarkSmoother.apply(...)",
                "desc": "Smooths landmarks, filters low-confidence jumps, and briefly retains missing points."
              },
              {
                "id": "Pose.smoother_reset",
                "name": "LandmarkSmoother.reset()",
                "desc": "Clears the previous-landmark and missing-frame history."
              },
              {
                "id": "Pose.close",
                "name": "PoseDetector.close()",
                "desc": "Closes the underlying landmarker once under its lock."
              }
            ]
          }
        ]
      },
      {
        "id": "RTC",
        "label": "rtc.py",
        "type": "module",
        "x": 370,
        "y": 620,
        "w": 280,
        "sections": [
          {
            "title": "Connection configuration",
            "attrs": [
              {
                "id": "RTC.build",
                "name": "build_ice_servers(...)",
                "desc": "Builds STUN/TURN settings from the deployment environment."
              }
            ]
          }
        ]
      },
      {
        "id": "Stream",
        "label": "stream.py / WorkoutProcessor",
        "type": "class",
        "x": 730,
        "y": 60,
        "w": 315,
        "sections": [
          {
            "title": "WorkoutProcessor",
            "attrs": [
              {
                "id": "Stream.init",
                "name": "WorkoutProcessor.__init__(...)",
                "desc": "Initializes per-session exercise state, thresholds, lock, and smoother."
              },
              {
                "id": "Stream.reset",
                "name": "WorkoutProcessor.reset()",
                "desc": "Atomically resets exercise state and landmark smoothing."
              },
              {
                "id": "Stream.thresholds",
                "name": "WorkoutProcessor.update_thresholds(...)",
                "desc": "Applies calibration and clears any partial rep when settings change."
              },
              {
                "id": "Stream.call",
                "name": "WorkoutProcessor.__call__(frame)",
                "desc": "Processes one frame from image conversion through annotated frame return.",
                "detail": "The connected nodes show the ordered calls and data path.",
                "callChain": [
                  {
                    "id": "Stream.call",
                    "name": "WorkoutProcessor.__call__()",
                    "module": "pose_coach/stream.py",
                    "desc": "See role.md for this method's responsibility.",
                    "calls": [
                      {
                        "id": "Pose.detect",
                        "name": "PoseDetector.detect()",
                        "module": "pose_coach/pose.py",
                        "desc": "See role.md for this method's responsibility."
                      },
                      {
                        "id": "Pose.smooth",
                        "name": "LandmarkSmoother.apply()",
                        "module": "pose_coach/pose.py",
                        "desc": "See role.md for this method's responsibility."
                      },
                      {
                        "id": "Exercise.update",
                        "name": "update_exercise()",
                        "module": "pose_coach/exercises.py",
                        "desc": "See role.md for this method's responsibility."
                      },
                      {
                        "id": "Pose.draw_pose",
                        "name": "draw_pose()",
                        "module": "pose_coach/pose.py",
                        "desc": "See role.md for this method's responsibility."
                      },
                      {
                        "id": "Pose.draw_status",
                        "name": "draw_status()",
                        "module": "pose_coach/pose.py",
                        "desc": "See role.md for this method's responsibility."
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      {
        "id": "Exercise",
        "label": "exercises.py",
        "type": "module",
        "x": 1100,
        "y": 60,
        "w": 330,
        "sections": [
          {
            "title": "Exercise dispatch and counting",
            "attrs": [
              {
                "id": "Exercise.update",
                "name": "update_exercise(...)",
                "desc": "Routes the current pose to the selected exercise handler."
              },
              {
                "id": "Exercise.curl",
                "name": "_update_curl(...)",
                "desc": "Measures each visible elbow and updates independent left/right curl cycles and feedback."
              },
              {
                "id": "Exercise.tricep",
                "name": "_update_tricep_extension(...)",
                "desc": "Checks upper-body posture and overhead elbow position before advancing a tricep rep."
              },
              {
                "id": "Exercise.squat",
                "name": "_update_squat(...)",
                "desc": "Locks a visible side and counts a valid bottom-to-standing squat cycle."
              },
              {
                "id": "Exercise.state_reset",
                "name": "ExerciseState.reset()",
                "desc": "Resets counts, phases, side locks, and partial movement state."
              },
              {
                "id": "Exercise.state_interrupt",
                "name": "ExerciseState.interrupt()",
                "desc": "Cancels incomplete arm and squat progress while preserving completed counts."
              },
              {
                "id": "Exercise.arm_state",
                "name": "CurlArmState.update(...)",
                "desc": "Advances the extended-flexed-extended cycle and checks torso stability."
              },
              {
                "id": "Exercise.height",
                "name": "_squat_height_profile(...)",
                "desc": "Computes visible body and arm heights relative to the face and torso scale."
              }
            ]
          }
        ]
      },
      {
        "id": "Angles",
        "label": "angles.py",
        "type": "module",
        "x": 1480,
        "y": 60,
        "w": 310,
        "sections": [
          {
            "title": "Image geometry",
            "attrs": [
              {
                "id": "Angles.joint",
                "name": "angle_degrees_with_aspect(...)",
                "desc": "Computes a three-point joint angle using corrected image coordinates."
              },
              {
                "id": "Angles.vertical",
                "name": "angle_from_vertical_with_aspect(...)",
                "desc": "Measures an unsigned segment tilt from image vertical."
              },
              {
                "id": "Angles.signed",
                "name": "signed_angle_from_vertical_with_aspect(...)",
                "desc": "Measures signed trunk tilt for movement comparisons."
              },
              {
                "id": "Angles.distance",
                "name": "normalized_distance(...)",
                "desc": "Measures point displacement after correcting normalized x for frame aspect ratio."
              }
            ]
          }
        ]
      },
      {
        "id": "Overlay",
        "label": "pose.py / drawing",
        "type": "module",
        "x": 1100,
        "y": 500,
        "w": 330,
        "sections": [
          {
            "title": "Frame output",
            "attrs": [
              {
                "id": "Pose.draw_pose",
                "name": "draw_pose(...)",
                "desc": "Draws visible pose landmarks and full-body or upper-body connections."
              },
              {
                "id": "Pose.draw_status",
                "name": "draw_status(...)",
                "desc": "Draws rep count, phase, feedback, curl side totals, and angle values."
              },
              {
                "id": "Stream.return_frame",
                "name": "VideoFrame.from_ndarray(...)",
                "desc": "Wraps the annotated image as the video frame returned by the callback."
              }
            ]
          }
        ]
      },
      {
        "id": "Browser",
        "label": "Browser / WebRTC",
        "type": "module",
        "external": true,
        "x": 1480,
        "y": 500,
        "w": 310,
        "sections": [
          {
            "title": "External boundaries",
            "attrs": [
              {
                "id": "Browser.capture",
                "name": "Camera frame",
                "desc": "Browser camera frames enter the Python callback over WebRTC."
              },
              {
                "id": "Browser.preview",
                "name": "Annotated video preview",
                "desc": "The browser displays the frame returned by the WebRTC callback."
              },
              {
                "id": "Browser.mediapipe",
                "name": "MediaPipe Tasks",
                "desc": "External library that estimates one person pose landmarks per frame."
              }
            ]
          }
        ]
      }
    ],
    "CONNECTIONS": [
      [
        "App.prepare_model",
        "Pose.ensure",
        "#a6e3a1",
        false,
        "Validate / prepare"
      ],
      [
        "App.prepare_model",
        "App.create_detector",
        "#89b4fa",
        false,
        "Create tracker after model setup"
      ],
      [
        "Pose.ensure",
        "Asset.valid",
        "#a6e3a1",
        false
      ],
      [
        "Asset.valid",
        "Asset.hash",
        "#a6e3a1",
        false
      ],
      [
        "App.create_detector",
        "Pose.detector_init",
        "#a6e3a1",
        false
      ],
      [
        "App.create_processor",
        "Stream.init",
        "#a6e3a1",
        false
      ],
      [
        "App.ice",
        "RTC.build",
        "#a6e3a1",
        false
      ],
      [
        "App.register_callback",
        "Stream.call",
        "#f38ba8",
        true,
        "WebRTC callback"
      ],
      [
        "App.reset",
        "Stream.reset",
        "#f38ba8",
        true
      ],
      [
        "Browser.capture",
        "Stream.call",
        "#89b4fa",
        false,
        "Input frame"
      ],
      [
        "Stream.call",
        "Pose.detect",
        "#a6e3a1",
        false
      ],
      [
        "Pose.detect",
        "Browser.mediapipe",
        "#fab387",
        false
      ],
      [
        "Stream.call",
        "Pose.smooth",
        "#a6e3a1",
        false
      ],
      [
        "Pose.smooth",
        "Angles.distance",
        "#a6e3a1",
        false
      ],
      [
        "Stream.call",
        "Exercise.update",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.update",
        "Exercise.curl",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.update",
        "Exercise.tricep",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.update",
        "Exercise.squat",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.curl",
        "Exercise.arm_state",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.tricep",
        "Exercise.arm_state",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.squat",
        "Exercise.height",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.curl",
        "Angles.joint",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.tricep",
        "Angles.joint",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.squat",
        "Angles.joint",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.squat",
        "Angles.vertical",
        "#a6e3a1",
        false
      ],
      [
        "Exercise.curl",
        "Angles.signed",
        "#a6e3a1",
        false,
        "Torso stability input"
      ],
      [
        "Exercise.tricep",
        "Angles.signed",
        "#a6e3a1",
        false,
        "Upper-body stability input"
      ],
      [
        "Stream.call",
        "Pose.draw_pose",
        "#a6e3a1",
        false
      ],
      [
        "Stream.call",
        "Pose.draw_status",
        "#a6e3a1",
        false
      ],
      [
        "Pose.draw_pose",
        "Stream.return_frame",
        "#89b4fa",
        false
      ],
      [
        "Pose.draw_status",
        "Stream.return_frame",
        "#89b4fa",
        false
      ],
      [
        "Stream.return_frame",
        "Browser.preview",
        "#89b4fa",
        false,
        "Output frame"
      ],
      [
        "Stream.reset",
        "Exercise.state_reset",
        "#a6e3a1",
        false
      ],
      [
        "Stream.reset",
        "Pose.smoother_reset",
        "#a6e3a1",
        false
      ],
      [
        "Stream.thresholds",
        "Exercise.state_interrupt",
        "#a6e3a1",
        false
      ],
      [
        "Stream.thresholds",
        "Pose.smoother_reset",
        "#a6e3a1",
        false
      ],
      [
        "Stream.call",
        "Exercise.state_interrupt",
        "#a6e3a1",
        false,
        "Interrupt when pose is lost"
      ],
      [
        "Stream.call",
        "Pose.smoother_reset",
        "#a6e3a1",
        false,
        "Clear smoothing when pose is lost"
      ]
    ],
    "GROUPS": [
      {
        "id": "g-app",
        "label": "Application and streaming",
        "nodes": [
          "App",
          "RTC",
          "Stream"
        ],
        "color": "#f9e2af",
        "bg": "rgba(249,226,175,0.035)"
      },
      {
        "id": "g-pose",
        "label": "Pose and model",
        "nodes": [
          "Asset",
          "Pose"
        ],
        "color": "#89b4fa",
        "bg": "rgba(137,180,250,0.035)"
      },
      {
        "id": "g-motion",
        "label": "Exercise logic and geometry",
        "nodes": [
          "Exercise",
          "Angles"
        ],
        "color": "#a6e3a1",
        "bg": "rgba(166,227,161,0.035)"
      },
      {
        "id": "g-output",
        "label": "Overlay and browser",
        "nodes": [
          "Overlay",
          "Browser"
        ],
        "color": "#f5c2e7",
        "bg": "rgba(245,194,231,0.035)"
      }
    ]
  },
  "exercise_logic": {
    "title": "Exercise Logic — Pose, Angles, and Rep State",
    "sub": "Landmarks → posture gates → endpoint state → valid rep and feedback",
    "navLabel": "Exercise logic",
    "navSub": "Curl / tricep / squat",
    "NODES": [
      {
        "id": "Dispatch",
        "label": "update_exercise()",
        "type": "entry",
        "x": 30,
        "y": 220,
        "w": 290,
        "sections": [
          {
            "title": "Dispatch by exercise",
            "attrs": [
              {
                "id": "Dispatch.update",
                "name": "update_exercise(...)",
                "desc": "Routes the current pose to the selected exercise handler."
              }
            ]
          }
        ]
      },
      {
        "id": "Curl",
        "label": "Bicep Curl",
        "type": "class",
        "x": 380,
        "y": 60,
        "w": 330,
        "sections": [
          {
            "title": "Curl posture processing",
            "attrs": [
              {
                "id": "Curl.update",
                "name": "_update_curl(...)",
                "desc": "Measures each visible elbow and updates independent left/right curl cycles and feedback."
              },
              {
                "id": "Curl.torso",
                "name": "_torso_measure(...)",
                "desc": "Selects visible shoulder/hip pairs and uses the hip center as the curl drift anchor."
              },
              {
                "id": "Curl.side",
                "name": "_best_side(...)",
                "desc": "Chooses the landmark chain with the highest minimum visibility."
              }
            ]
          }
        ]
      },
      {
        "id": "Tricep",
        "label": "Seated Overhead Tricep",
        "type": "class",
        "x": 380,
        "y": 520,
        "w": 350,
        "sections": [
          {
            "title": "Upper-body posture",
            "attrs": [
              {
                "id": "Tricep.update",
                "name": "_update_tricep_extension(...)",
                "desc": "Checks upper-body posture and overhead elbow position before advancing a tricep rep."
              },
              {
                "id": "Tricep.reference",
                "name": "_tricep_upper_torso_measure(...)",
                "desc": "Measures head/shoulder stability without reading hips or lower-body landmarks."
              },
              {
                "id": "Tricep.posture",
                "name": "_tricep_posture_feedback(...)",
                "desc": "Checks head-above-shoulders ordering and upper-body uprightness."
              },
              {
                "id": "Tricep.head",
                "name": "_visible_head_points(...)",
                "desc": "Collects visible face landmarks used as a head-height proxy."
              },
              {
                "id": "Tricep.y",
                "name": "_visible_landmark_y(...)",
                "desc": "Returns y only for a visible, finite landmark."
              }
            ]
          }
        ]
      },
      {
        "id": "Squat",
        "label": "Squat",
        "type": "class",
        "x": 380,
        "y": 1110,
        "w": 350,
        "sections": [
          {
            "title": "Squat height and standing gates",
            "attrs": [
              {
                "id": "Squat.update",
                "name": "_update_squat(...)",
                "desc": "Locks a visible side and counts a valid bottom-to-standing squat cycle."
              },
              {
                "id": "Squat.head_top",
                "name": "_top_visible_head_y(...)",
                "desc": "Returns the highest visible face landmark y coordinate."
              },
              {
                "id": "Squat.profile",
                "name": "_squat_height_profile(...)",
                "desc": "Computes visible body and arm heights relative to the face and torso scale."
              },
              {
                "id": "Squat.feedback",
                "name": "_squat_height_feedback(...)",
                "desc": "Rejects invalid trunk lean, body height ordering, or arm height."
              }
            ]
          }
        ]
      },
      {
        "id": "ArmState",
        "label": "CurlArmState",
        "type": "class",
        "x": 790,
        "y": 260,
        "w": 370,
        "sections": [
          {
            "title": "Rep cycle and stability",
            "attrs": [
              {
                "id": "ArmState.update",
                "name": "update(...)",
                "desc": "Advances the arm endpoint state and only counts a valid flexion-and-return cycle."
              },
              {
                "id": "ArmState.begin",
                "name": "_begin_cycle(...)",
                "desc": "Captures the position, scale, and tilt baseline for a new rep cycle."
              },
              {
                "id": "ArmState.observe",
                "name": "_observe_torso(...)",
                "desc": "Invalidates a cycle when the torso exceeds movement or tilt limits."
              },
              {
                "id": "ArmState.interrupt",
                "name": "interrupt()",
                "desc": "Cancels an incomplete arm cycle and clears candidate endpoint frames."
              },
              {
                "id": "ArmState.clear",
                "name": "_clear_cycle()",
                "desc": "Clears the active cycle and its torso reference values."
              }
            ]
          }
        ]
      },
      {
        "id": "Geometry",
        "label": "angles.py",
        "type": "module",
        "x": 1240,
        "y": 230,
        "w": 350,
        "sections": [
          {
            "title": "Geometry methods",
            "attrs": [
              {
                "id": "Geometry.joint",
                "name": "angle_degrees_with_aspect(...)",
                "desc": "Computes a three-point joint angle using corrected image coordinates."
              },
              {
                "id": "Geometry.tilt",
                "name": "signed_angle_from_vertical_with_aspect(...)",
                "desc": "Measures signed trunk tilt for movement comparisons."
              },
              {
                "id": "Geometry.vertical",
                "name": "angle_from_vertical_with_aspect(...)",
                "desc": "Measures an unsigned segment tilt from image vertical."
              }
            ]
          }
        ]
      },
      {
        "id": "Thresholds",
        "label": "ExerciseThresholds",
        "type": "data",
        "x": 1240,
        "y": 680,
        "w": 350,
        "sections": [
          {
            "title": "Calibration inputs",
            "attrs": [
              {
                "id": "Thresholds.validate",
                "name": "__post_init__()",
                "desc": "Validates angle ranges, endpoint ordering, and movement margins."
              },
              {
                "id": "Thresholds.curl",
                "name": "curl_flexed / curl_extended",
                "val": "75° / 145° defaults",
                "desc": "Default bicep curl flexion and extension angle limits."
              },
              {
                "id": "Thresholds.tricep",
                "name": "tricep_flexed / tricep_extended",
                "val": "100° / 150° defaults",
                "desc": "Default tricep extension flexion and extension angle limits."
              },
              {
                "id": "Thresholds.squat",
                "name": "squat_bottom / squat_standing",
                "val": "105° / 155° defaults",
                "desc": "Default squat bottom and standing knee angle limits."
              }
            ]
          }
        ]
      }
    ],
    "CONNECTIONS": [
      [
        "Dispatch.update",
        "Curl.update",
        "#a6e3a1",
        false,
        "Bicep Curl"
      ],
      [
        "Dispatch.update",
        "Tricep.update",
        "#a6e3a1",
        false,
        "Tricep extension"
      ],
      [
        "Dispatch.update",
        "Squat.update",
        "#a6e3a1",
        false,
        "Squat"
      ],
      [
        "Curl.update",
        "Curl.torso",
        "#a6e3a1",
        false
      ],
      [
        "Curl.torso",
        "Curl.side",
        "#a6e3a1",
        false
      ],
      [
        "Curl.update",
        "ArmState.update",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.update",
        "Tricep.reference",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.update",
        "Tricep.posture",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.update",
        "Tricep.y",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.reference",
        "Tricep.head",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.head",
        "Tricep.y",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.update",
        "ArmState.update",
        "#a6e3a1",
        false
      ],
      [
        "Squat.update",
        "Squat.profile",
        "#a6e3a1",
        false
      ],
      [
        "Squat.update",
        "Squat.feedback",
        "#a6e3a1",
        false
      ],
      [
        "Squat.update",
        "Geometry.joint",
        "#a6e3a1",
        false
      ],
      [
        "Squat.update",
        "Geometry.vertical",
        "#a6e3a1",
        false
      ],
      [
        "Curl.update",
        "Geometry.joint",
        "#a6e3a1",
        false
      ],
      [
        "Curl.torso",
        "Geometry.tilt",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.update",
        "Geometry.joint",
        "#a6e3a1",
        false
      ],
      [
        "Tricep.reference",
        "Geometry.tilt",
        "#a6e3a1",
        false
      ],
      [
        "ArmState.update",
        "ArmState.begin",
        "#a6e3a1",
        false
      ],
      [
        "ArmState.update",
        "ArmState.observe",
        "#a6e3a1",
        false
      ],
      [
        "ArmState.interrupt",
        "ArmState.clear",
        "#a6e3a1",
        false
      ],
      [
        "Curl.update",
        "Thresholds.curl",
        "#89b4fa",
        false,
        "Read calibration"
      ],
      [
        "Tricep.update",
        "Thresholds.tricep",
        "#89b4fa",
        false,
        "Read calibration"
      ],
      [
        "Squat.update",
        "Thresholds.squat",
        "#89b4fa",
        false,
        "Read calibration"
      ],
      [
        "Squat.profile",
        "Squat.head_top",
        "#a6e3a1",
        false
      ]
    ],
    "GROUPS": [
      {
        "id": "g-arms",
        "label": "Arm exercises",
        "nodes": [
          "Curl",
          "Tricep",
          "ArmState"
        ],
        "color": "#89b4fa",
        "bg": "rgba(137,180,250,0.035)"
      },
      {
        "id": "g-squat",
        "label": "Squat exercise",
        "nodes": [
          "Squat"
        ],
        "color": "#a6e3a1",
        "bg": "rgba(166,227,161,0.035)"
      },
      {
        "id": "g-shared",
        "label": "Shared calculations and settings",
        "nodes": [
          "Dispatch",
          "Geometry",
          "Thresholds"
        ],
        "color": "#f9e2af",
        "bg": "rgba(249,226,175,0.035)"
      }
    ]
  },
  "method_map": {
    "title": "Source Method Map — Browse by File",
    "sub": "Method entries by source file; connections show calls, callbacks, and data flow",
    "navLabel": "Method map",
    "navSub": "Core Python files",
    "NODES": [
      {
        "id": "AppFile",
        "label": "app.py",
        "type": "entry",
        "x": 30,
        "y": 60,
        "w": 310,
        "sections": [
          {
            "title": "Top-level script stages (not function definitions)",
            "attrs": [
              {
                "id": "AppFile.model",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              },
              {
                "id": "AppFile.detector",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              },
              {
                "id": "AppFile.processor",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              },
              {
                "id": "AppFile.ice",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              },
              {
                "id": "AppFile.webrtc",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              },
              {
                "id": "AppFile.reset",
                "name": "Pose or video output",
                "desc": "External camera or pose output shown at this boundary."
              }
            ]
          }
        ]
      },
      {
        "id": "AnglesFile",
        "label": "angles.py",
        "type": "module",
        "x": 380,
        "y": 60,
        "w": 335,
        "sections": [
          {
            "title": "Geometry functions",
            "attrs": [
              {
                "id": "AnglesFile.distance",
                "name": "normalized_distance(...)",
                "desc": "Measures point displacement after correcting normalized x for frame aspect ratio."
              },
              {
                "id": "AnglesFile.angle",
                "name": "angle_degrees(...)",
                "desc": "Convenience wrapper for the aspect-corrected three-point angle helper."
              },
              {
                "id": "AnglesFile.aspect_angle",
                "name": "angle_degrees_with_aspect(...)",
                "desc": "Computes a three-point joint angle using corrected image coordinates."
              },
              {
                "id": "AnglesFile.vertical",
                "name": "angle_from_vertical(...)",
                "desc": "Convenience wrapper for the absolute segment angle from vertical."
              },
              {
                "id": "AnglesFile.aspect_vertical",
                "name": "angle_from_vertical_with_aspect(...)",
                "desc": "Measures an unsigned segment tilt from image vertical."
              },
              {
                "id": "AnglesFile.signed_vertical",
                "name": "signed_angle_from_vertical_with_aspect(...)",
                "desc": "Measures signed trunk tilt for movement comparisons."
              }
            ]
          }
        ]
      },
      {
        "id": "AssetFile",
        "label": "model_asset.py",
        "type": "module",
        "x": 380,
        "y": 360,
        "w": 335,
        "sections": [
          {
            "title": "Model validation",
            "attrs": [
              {
                "id": "AssetFile.hash",
                "name": "sha256_file(path)",
                "desc": "Computes the model digest in fixed-size chunks."
              },
              {
                "id": "AssetFile.valid",
                "name": "is_valid_model(path)",
                "desc": "Requires an existing file, minimum size, and the pinned SHA-256 digest."
              }
            ]
          }
        ]
      },
      {
        "id": "RtcFile",
        "label": "rtc.py",
        "type": "module",
        "x": 380,
        "y": 540,
        "w": 335,
        "sections": [
          {
            "title": "ICE configuration",
            "attrs": [
              {
                "id": "RtcFile.build",
                "name": "build_ice_servers(...)",
                "desc": "Builds STUN/TURN settings from the deployment environment."
              }
            ]
          }
        ]
      },
      {
        "id": "PoseFile",
        "label": "pose.py",
        "type": "class",
        "x": 760,
        "y": 60,
        "w": 360,
        "sections": [
          {
            "title": "Model and pose detection",
            "attrs": [
              {
                "id": "PoseFile.import",
                "name": "_import_video_mediapipe()",
                "desc": "Imports video inference without probing the unused audio-recording backend."
              },
              {
                "id": "PoseFile.ensure",
                "name": "ensure_model()",
                "desc": "Returns the pinned model or downloads, verifies, and atomically installs it."
              },
              {
                "id": "PoseFile.detector_init",
                "name": "PoseDetector.__init__(model_path)",
                "desc": "Configures the video landmarker and protects access with a lock."
              },
              {
                "id": "PoseFile.detect",
                "name": "PoseDetector.detect(rgb_frame)",
                "desc": "Runs timestamped video inference and returns the first detected pose."
              },
              {
                "id": "PoseFile.close",
                "name": "PoseDetector.close()",
                "desc": "Closes the underlying landmarker once under its lock."
              }
            ]
          },
          {
            "title": "Smoothing and drawing",
            "attrs": [
              {
                "id": "PoseFile.smooth_init",
                "name": "LandmarkSmoother.__init__(...)",
                "desc": "Sets smoothing strength, jump rejection distance, and missing-point hold duration."
              },
              {
                "id": "PoseFile.smooth_reset",
                "name": "LandmarkSmoother.reset()",
                "desc": "Clears the previous-landmark and missing-frame history."
              },
              {
                "id": "PoseFile.smooth_apply",
                "name": "LandmarkSmoother.apply(...)",
                "desc": "Smooths landmarks, filters low-confidence jumps, and briefly retains missing points."
              },
              {
                "id": "PoseFile.draw_pose",
                "name": "draw_pose(...)",
                "desc": "Draws visible pose landmarks and full-body or upper-body connections."
              },
              {
                "id": "PoseFile.draw_status",
                "name": "draw_status(...)",
                "desc": "Draws rep count, phase, feedback, curl side totals, and angle values."
              }
            ]
          }
        ]
      },
      {
        "id": "StreamFile",
        "label": "stream.py",
        "type": "class",
        "x": 1160,
        "y": 60,
        "w": 360,
        "sections": [
          {
            "title": "WorkoutProcessor",
            "attrs": [
              {
                "id": "StreamFile.init",
                "name": "__init__(exercise, detector, thresholds)",
                "desc": "Creates the processor-owned state and its frame synchronization tools."
              },
              {
                "id": "StreamFile.reset",
                "name": "reset()",
                "desc": "Resets the session exercise state and landmark smoother."
              },
              {
                "id": "StreamFile.thresholds",
                "name": "update_thresholds(thresholds)",
                "desc": "Replaces settings and interrupts partial progress when they change."
              },
              {
                "id": "StreamFile.call",
                "name": "__call__(frame)",
                "desc": "Runs detection, tracking, exercise logic, and overlay drawing for one frame."
              }
            ]
          }
        ]
      },
      {
        "id": "ExerciseFile",
        "label": "exercises.py",
        "type": "module",
        "x": 1560,
        "y": 60,
        "w": 410,
        "sections": [
          {
            "title": "Configuration and state methods",
            "attrs": [
              {
                "id": "ExerciseFile.thresholds",
                "name": "ExerciseThresholds.__post_init__()",
                "desc": "Rejects invalid thresholds before they enter the live session."
              },
              {
                "id": "ExerciseFile.arm_interrupt",
                "name": "CurlArmState.interrupt()",
                "desc": "Clears the partial arm cycle but retains its completed rep total."
              },
              {
                "id": "ExerciseFile.arm_clear",
                "name": "CurlArmState._clear_cycle()",
                "desc": "Resets active-cycle and torso-baseline fields."
              },
              {
                "id": "ExerciseFile.arm_begin",
                "name": "CurlArmState._begin_cycle(...)",
                "desc": "Stores a validated torso baseline for the next rep."
              },
              {
                "id": "ExerciseFile.arm_observe",
                "name": "CurlArmState._observe_torso(...)",
                "desc": "Checks active-cycle displacement and tilt against configured margins."
              },
              {
                "id": "ExerciseFile.arm_update",
                "name": "CurlArmState.update(...)",
                "desc": "Advances the extended-flexed-extended cycle and checks torso stability."
              },
              {
                "id": "ExerciseFile.state_reset",
                "name": "ExerciseState.reset()",
                "desc": "Resets counts, phases, side locks, and partial movement state."
              },
              {
                "id": "ExerciseFile.state_interrupt",
                "name": "ExerciseState.interrupt()",
                "desc": "Cancels incomplete arm and squat progress while preserving completed counts."
              }
            ]
          },
          {
            "title": "Visibility, torso, and dispatch",
            "attrs": [
              {
                "id": "ExerciseFile.point",
                "name": "_point(...)",
                "desc": "Reads normalized x/y coordinates from one landmark."
              },
              {
                "id": "ExerciseFile.visibility",
                "name": "_visibility(...)",
                "desc": "Returns the weakest visibility score in a landmark chain."
              },
              {
                "id": "ExerciseFile.best_side",
                "name": "_best_side(...)",
                "desc": "Chooses the landmark chain with the highest minimum visibility."
              },
              {
                "id": "ExerciseFile.torso",
                "name": "_torso_measure(...)",
                "desc": "Selects visible shoulder/hip pairs and uses the hip center as the curl drift anchor."
              },
              {
                "id": "ExerciseFile.dispatch",
                "name": "update_exercise(...)",
                "desc": "Routes the current pose to the selected exercise handler."
              }
            ]
          },
          {
            "title": "Curl / Tricep / Squat",
            "attrs": [
              {
                "id": "ExerciseFile.curl",
                "name": "_update_curl(...)",
                "desc": "Measures each visible elbow and updates independent left/right curl cycles and feedback."
              },
              {
                "id": "ExerciseFile.landmark_point",
                "name": "_visible_landmark_point(...)",
                "desc": "Validates landmark visibility and finite x/y coordinates."
              },
              {
                "id": "ExerciseFile.landmark_y",
                "name": "_visible_landmark_y(...)",
                "desc": "Returns y only for a visible, finite landmark."
              },
              {
                "id": "ExerciseFile.head_points",
                "name": "_visible_head_points(...)",
                "desc": "Collects visible face landmarks used as a head-height proxy."
              },
              {
                "id": "ExerciseFile.head_top",
                "name": "_top_visible_head_y(...)",
                "desc": "Returns the highest visible face landmark y coordinate."
              },
              {
                "id": "ExerciseFile.tricep_measure",
                "name": "_tricep_upper_torso_measure(...)",
                "desc": "Measures head/shoulder stability without reading hips or lower-body landmarks."
              },
              {
                "id": "ExerciseFile.tricep_posture",
                "name": "_tricep_posture_feedback(...)",
                "desc": "Checks head-above-shoulders ordering and upper-body uprightness."
              },
              {
                "id": "ExerciseFile.tricep",
                "name": "_update_tricep_extension(...)",
                "desc": "Checks upper-body posture and overhead elbow position before advancing a tricep rep."
              },
              {
                "id": "ExerciseFile.squat_profile",
                "name": "_squat_height_profile(...)",
                "desc": "Computes visible body and arm heights relative to the face and torso scale."
              },
              {
                "id": "ExerciseFile.squat_feedback",
                "name": "_squat_height_feedback(...)",
                "desc": "Rejects invalid trunk lean, body height ordering, or arm height."
              },
              {
                "id": "ExerciseFile.squat",
                "name": "_update_squat(...)",
                "desc": "Locks a visible side and counts a valid bottom-to-standing squat cycle."
              }
            ]
          }
        ]
      }
    ],
    "CONNECTIONS": [
      [
        "AppFile.model",
        "PoseFile.ensure",
        "#a6e3a1",
        false
      ],
      [
        "AppFile.detector",
        "PoseFile.detector_init",
        "#a6e3a1",
        false
      ],
      [
        "PoseFile.ensure",
        "AssetFile.valid",
        "#a6e3a1",
        false
      ],
      [
        "AssetFile.valid",
        "AssetFile.hash",
        "#a6e3a1",
        false
      ],
      [
        "AppFile.processor",
        "StreamFile.init",
        "#a6e3a1",
        false
      ],
      [
        "AppFile.ice",
        "RtcFile.build",
        "#a6e3a1",
        false
      ],
      [
        "AppFile.webrtc",
        "StreamFile.call",
        "#f38ba8",
        true,
        "Register callback"
      ],
      [
        "AppFile.reset",
        "StreamFile.reset",
        "#f38ba8",
        true
      ],
      [
        "StreamFile.call",
        "PoseFile.detect",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.call",
        "PoseFile.smooth_apply",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.call",
        "ExerciseFile.dispatch",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.call",
        "PoseFile.draw_pose",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.call",
        "PoseFile.draw_status",
        "#a6e3a1",
        false
      ],
      [
        "PoseFile.smooth_apply",
        "AnglesFile.distance",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.dispatch",
        "ExerciseFile.curl",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.dispatch",
        "ExerciseFile.tricep",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.dispatch",
        "ExerciseFile.squat",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.curl",
        "ExerciseFile.torso",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.curl",
        "ExerciseFile.arm_update",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep",
        "ExerciseFile.tricep_measure",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep",
        "ExerciseFile.tricep_posture",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep",
        "ExerciseFile.head_top",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep",
        "ExerciseFile.arm_update",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep_measure",
        "ExerciseFile.head_points",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.head_points",
        "ExerciseFile.landmark_point",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat",
        "ExerciseFile.squat_profile",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat",
        "ExerciseFile.squat_feedback",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat_profile",
        "ExerciseFile.head_top",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat_profile",
        "ExerciseFile.landmark_y",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.landmark_y",
        "ExerciseFile.landmark_point",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.arm_update",
        "ExerciseFile.arm_begin",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.arm_update",
        "ExerciseFile.arm_observe",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.arm_interrupt",
        "ExerciseFile.arm_clear",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.state_interrupt",
        "ExerciseFile.arm_interrupt",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.reset",
        "ExerciseFile.state_reset",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.reset",
        "PoseFile.smooth_reset",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.thresholds",
        "ExerciseFile.state_interrupt",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.thresholds",
        "PoseFile.smooth_reset",
        "#a6e3a1",
        false
      ],
      [
        "StreamFile.call",
        "ExerciseFile.state_interrupt",
        "#a6e3a1",
        false,
        "No-pose branch"
      ],
      [
        "ExerciseFile.curl",
        "AnglesFile.aspect_angle",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep",
        "AnglesFile.aspect_angle",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat",
        "AnglesFile.aspect_angle",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.torso",
        "AnglesFile.signed_vertical",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.tricep_measure",
        "AnglesFile.signed_vertical",
        "#a6e3a1",
        false
      ],
      [
        "ExerciseFile.squat",
        "AnglesFile.aspect_vertical",
        "#a6e3a1",
        false
      ]
    ],
    "GROUPS": [
      {
        "id": "g-ui-methods",
        "label": "UI and frame pipeline",
        "nodes": [
          "AppFile",
          "StreamFile"
        ],
        "color": "#f9e2af",
        "bg": "rgba(249,226,175,0.035)"
      },
      {
        "id": "g-model-methods",
        "label": "Model and pose processing",
        "nodes": [
          "AssetFile",
          "PoseFile"
        ],
        "color": "#89b4fa",
        "bg": "rgba(137,180,250,0.035)"
      },
      {
        "id": "g-domain-methods",
        "label": "Exercise logic and geometry",
        "nodes": [
          "ExerciseFile",
          "AnglesFile"
        ],
        "color": "#a6e3a1",
        "bg": "rgba(166,227,161,0.035)"
      },
      {
        "id": "g-network-methods",
        "label": "Network configuration",
        "nodes": [
          "RtcFile"
        ],
        "color": "#f5c2e7",
        "bg": "rgba(245,194,231,0.035)"
      }
    ]
  },
  "test_map": {
    "title": "Regression Map — Test Methods to Code",
    "sub": "Shows behavior covered by repository test source; excludes live camera and remote network verification",
    "navLabel": "Test map",
    "navSub": "Tests to implementation",
    "NODES": [
      {
        "id": "AssetTests",
        "label": "tests/test_pose_asset.py",
        "type": "class",
        "x": 30,
        "y": 60,
        "w": 360,
        "sections": [
          {
            "title": "PoseAssetTests",
            "attrs": [
              {
                "id": "AssetTests.digest",
                "name": "test_bundled_model_matches_pinned_digest()",
                "desc": "Verifies the bundled model against the expected integrity digest."
              },
              {
                "id": "AssetTests.modified",
                "name": "test_large_but_modified_file_is_rejected()",
                "desc": "Ensures a large file with the wrong digest is rejected."
              }
            ]
          }
        ]
      },
      {
        "id": "RtcTests",
        "label": "tests/test_rtc.py",
        "type": "class",
        "x": 30,
        "y": 300,
        "w": 370,
        "sections": [
          {
            "title": "RtcConfigurationTests",
            "attrs": [
              {
                "id": "RtcTests.default",
                "name": "test_defaults_to_stun_without_turn_credentials()",
                "desc": "Checks the STUN-only default when no TURN credentials are set."
              },
              {
                "id": "RtcTests.turn",
                "name": "test_adds_configured_turn_servers()",
                "desc": "Checks valid TURN servers are appended to the ICE configuration."
              },
              {
                "id": "RtcTests.requires",
                "name": "test_requires_credentials_for_turn_urls()",
                "desc": "Checks TURN URLs require both username and credential."
              },
              {
                "id": "RtcTests.orphan",
                "name": "test_rejects_credentials_without_turn_urls()",
                "desc": "Checks credentials are rejected without TURN URLs."
              },
              {
                "id": "RtcTests.scheme",
                "name": "test_rejects_non_turn_url()",
                "desc": "Checks non-TURN schemes are rejected in TURN settings."
              }
            ]
          }
        ]
      },
      {
        "id": "TrackingTests",
        "label": "tests/test_tracking.py",
        "type": "class",
        "x": 30,
        "y": 690,
        "w": 430,
        "sections": [
          {
            "title": "GeometryTests",
            "attrs": [
              {
                "id": "TrackingTests.angle",
                "name": "test_angle_corrects_normalized_coordinates_for_wide_frame()",
                "desc": "Checks aspect correction for a known joint angle."
              },
              {
                "id": "TrackingTests.distance",
                "name": "test_landmark_jump_gate_uses_aspect_corrected_distance()",
                "desc": "Checks the jump-distance calculation uses frame aspect ratio."
              }
            ]
          },
          {
            "title": "CurlTrackingTests",
            "attrs": [
              {
                "id": "TrackingTests.setup",
                "name": "setUp()",
                "desc": "Builds default thresholds shared by the curl tracking cases."
              },
              {
                "id": "TrackingTests.start",
                "name": "_start_extended(arm)",
                "desc": "Places an arm state at its initial extension endpoint."
              },
              {
                "id": "TrackingTests.count",
                "name": "test_counts_on_first_extension_after_one_flexed_frame()",
                "desc": "Checks a flex followed by extension increments the count once."
              },
              {
                "id": "TrackingTests.drift",
                "name": "test_rejects_cycle_when_torso_moves_beyond_margin()",
                "desc": "Checks torso displacement beyond the margin rejects a curl cycle."
              },
              {
                "id": "TrackingTests.baseline",
                "name": "test_torso_guard_starts_at_the_extended_position()",
                "desc": "Checks the torso reference is captured at the extended start."
              },
              {
                "id": "TrackingTests.interrupt",
                "name": "test_interruption_requires_extension_before_another_rep()",
                "desc": "Checks interruption clears partial progress and requires a new start."
              }
            ]
          },
          {
            "title": "SquatTrackingTests / TorsoTrackingTests / ThresholdTests",
            "attrs": [
              {
                "id": "TrackingTests.landmarks",
                "name": "_landmarks()",
                "desc": "Creates 33 synthetic landmarks with visibility disabled by default."
              },
              {
                "id": "TrackingTests.lock_side",
                "name": "test_selected_squat_side_does_not_switch_mid_session()",
                "desc": "Checks the selected squat side stays locked during tracking."
              },
              {
                "id": "TrackingTests.reset_side",
                "name": "test_reset_releases_selected_side()",
                "desc": "Checks reset clears the squat-side lock and count."
              },
              {
                "id": "TrackingTests.reacquire",
                "name": "test_reacquires_visible_torso_side_when_no_curl_is_in_motion()",
                "desc": "Checks torso tracking can reacquire the visible shoulder/hip side."
              },
              {
                "id": "TrackingTests.lost_squat",
                "name": "test_lost_squat_side_cancels_partial_rep_before_reselection()",
                "desc": "Checks losing the selected squat chain cancels its partial rep."
              },
              {
                "id": "TrackingTests.invalid_threshold",
                "name": "test_rejects_overlapping_flexed_and_extended_thresholds()",
                "desc": "Checks overlapping curl endpoint thresholds raise a validation error."
              }
            ]
          }
        ]
      },
      {
        "id": "Targets",
        "label": "Production code under test",
        "type": "module",
        "x": 650,
        "y": 180,
        "w": 390,
        "sections": [
          {
            "title": "Integrity, RTC, geometry, and state logic",
            "attrs": [
              {
                "id": "Targets.valid",
                "name": "model_asset.is_valid_model()",
                "desc": "Checks model file existence, minimum size, and pinned digest."
              },
              {
                "id": "Targets.ice",
                "name": "rtc.build_ice_servers()",
                "desc": "Validates TURN settings and returns the ICE server list."
              },
              {
                "id": "Targets.angle",
                "name": "angles.angle_degrees_with_aspect()",
                "desc": "Computes a frame-aspect-corrected 2D joint angle."
              },
              {
                "id": "Targets.distance",
                "name": "angles.normalized_distance()",
                "desc": "Computes frame-aspect-corrected landmark distance."
              },
              {
                "id": "Targets.arm",
                "name": "exercises.CurlArmState.update()",
                "desc": "Advances the curl/tricep endpoint state and stability check."
              },
              {
                "id": "Targets.exercise_state",
                "name": "exercises.ExerciseState.reset()",
                "desc": "Resets exercise counts and selected-side state."
              },
              {
                "id": "Targets.curl",
                "name": "exercises.update_exercise() / _update_curl()",
                "desc": "Dispatches a pose and updates the curl branch."
              },
              {
                "id": "Targets.squat",
                "name": "exercises._update_squat()",
                "desc": "Updates squat posture, side lock, phases, and rep count."
              },
              {
                "id": "Targets.thresholds",
                "name": "exercises.ExerciseThresholds.__post_init__()",
                "desc": "Validates exercise angle thresholds and movement margins."
              }
            ]
          }
        ]
      }
    ],
    "CONNECTIONS": [
      [
        "AssetTests.digest",
        "Targets.valid",
        "#89b4fa",
        false
      ],
      [
        "AssetTests.modified",
        "Targets.valid",
        "#89b4fa",
        false
      ],
      [
        "RtcTests.default",
        "Targets.ice",
        "#89b4fa",
        false
      ],
      [
        "RtcTests.turn",
        "Targets.ice",
        "#89b4fa",
        false
      ],
      [
        "RtcTests.requires",
        "Targets.ice",
        "#89b4fa",
        false
      ],
      [
        "RtcTests.orphan",
        "Targets.ice",
        "#89b4fa",
        false
      ],
      [
        "RtcTests.scheme",
        "Targets.ice",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.angle",
        "Targets.angle",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.distance",
        "Targets.distance",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.start",
        "Targets.arm",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.count",
        "Targets.arm",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.drift",
        "Targets.arm",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.baseline",
        "Targets.arm",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.interrupt",
        "Targets.arm",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.lock_side",
        "Targets.squat",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.reset_side",
        "Targets.exercise_state",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.reacquire",
        "Targets.curl",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.lost_squat",
        "Targets.squat",
        "#89b4fa",
        false
      ],
      [
        "TrackingTests.invalid_threshold",
        "Targets.thresholds",
        "#89b4fa",
        false
      ]
    ],
    "GROUPS": [
      {
        "id": "g-tests",
        "label": "Test files",
        "nodes": [
          "AssetTests",
          "RtcTests",
          "TrackingTests"
        ],
        "color": "#89b4fa",
        "bg": "rgba(137,180,250,0.035)"
      },
      {
        "id": "g-prod-targets",
        "label": "Production code under test",
        "nodes": [
          "Targets"
        ],
        "color": "#a6e3a1",
        "bg": "rgba(166,227,161,0.035)"
      }
    ]
  }
};
