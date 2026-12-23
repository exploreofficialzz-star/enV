/**
 * The on-device pose detector the 3D step reads videos with: MediaPipe Pose (Apache-2.0), as published on npm, loaded from the same
 * public package server the depth step uses. Nothing is sent anywhere: the video is read on the person's own device.
 */
export const POSE_VERSION = "0.5.1675469404";
export const POSE_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/pose@${POSE_VERSION}/`;
/** The hash of `pose.js` in that version, so a changed file on the server is refused. */
export const POSE_SCRIPT_INTEGRITY = "sha384-qcJQ+n/ZcF15Xu2EoRupB4Av+GEAGeW0Td1mp2A90u0NdNLzLYQVMUq1Ax1YAHqk";
