import React from "react";
import { Image, StyleSheet } from "react-native";

// Keep paper behind content. Never dim text, dietary warnings or dish photos.
export default function Paper() {
  return <Image source={require("../../assets/brand/fibre.png")} resizeMode="repeat"
    pointerEvents="none" accessible={false}
    style={[StyleSheet.absoluteFill, { width: "100%", height: "100%", opacity: 0.026 }]} />;
}
