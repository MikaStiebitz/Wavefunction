"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Flip } from "gsap/Flip";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

gsap.registerPlugin(useGSAP, Flip, ScrollTrigger, SplitText);
gsap.defaults({ ease: "expo.out", duration: 0.45 });

export { gsap, useGSAP, Flip, ScrollTrigger, SplitText };
