// The fallen sun's fire: bodies for the shader table in vfx.js. FR turns heat (0 cold, 1 white) into the colour of a burning thing,
// A caster whose colour is colder than red burns blue instead (the Cantors). Every body also darkens what is behind it a little, so a flame has soot around it and never reads as a sheet of light.
export const RAMP = /* glsl */`vec3 FR(float h){ h=clamp(h,0.,1.); vec3 c=mix(vec3(.05,.004,.006),vec3(.62,.045,.008),smoothstep(0.,.32,h)); c=mix(c,vec3(1.35,.36,.045),smoothstep(.28,.62,h)); c=mix(c,vec3(2.5,1.45,.62),smoothstep(.62,1.,h)); return uC.b>uC.r?c.bgr*vec3(.8,1.,1.):c; }`;

// An upright tongue of fire that turns to face the camera. Its foot stands on the ground.
export const FLAME = /* glsl */`float y=vUv.y, n=N(vec2(p.x*.32+uSeed,y*.50-uTime*.75)), n2=N(vec2(p.x*.85+uSeed*2.3,y*1.25-uTime*1.5));
  float up=1.-pow(1.-clamp(k*7.,0.,1.),3.), x=p.x+(n2-.5)*.9*y+(n-.5)*.35, w=mix(.80,.16,y)*(.45+1.05*n);
  float body=smoothstep(1.,.15,abs(x)/w), top=smoothstep(1.,.30,y/up+(n2-.5)*.75), foot=smoothstep(0.,.11,y-.15*p.x*p.x-(n-.4)*.12); // a rounded, ragged bed: the card must not show a straight lower edge
  float heat=body*top*(1.15-.65*y)*(.35+1.05*n2)-k*.75; float f=smoothstep(.02,.22,heat), soot=body*top*smoothstep(1.,.35,k)*.55;
  gl_FragColor=vec4(FR(heat)*f*uP*foot,max(f*.55,soot*(1.-f))*foot*smoothstep(1.,.8,abs(p.x)));`;

// A burst in the air: a torn ball that hollows out from the middle and leaves soot.
export const BALL = /* glsl */`float r=length(p), k2=1.-pow(1.-k,3.); vec2 q=p*.42; float n=N(q*(1.2-.5*k2)+uSeed+vec2(0.,-uTime*.16)), n2=N(q*2.3+uSeed*3.-vec2(uTime*.1,uTime*.3));
  float d=r+(n-.5)*1.05+(n2-.5)*.45, body=smoothstep(.86,.38,d); float hole=smoothstep(k*1.25-.45,k*1.25+.15,d+n2*.3);
  float heat=body*hole*(1.2-.35*r)*(.45+.9*n2)-k*.62; float f=smoothstep(.02,.25,heat); float soot=body*(1.-k)*smoothstep(.05,.4,k)*.7;
  gl_FragColor=vec4(FR(heat)*f*uP,max(f*.6,soot*(1.-f)))*smoothstep(1.,.82,r);`;

// A pyre: the column that breaks out of a marked spot. Wide and torn at the foot, a needle above, clear enough to see through.
export const PYRE = /* glsl */`float y=vUv.y, n=N(vec2(p.x*.30+uSeed,y*1.1-uTime*1.3)), n2=N(vec2(p.x*.9+uSeed*2.,y*2.9-uTime*2.5));
  float up=1.-pow(1.-clamp(k*9.,0.,1.),3.), x=p.x+(n-.5)*.75*y+(n2-.5)*.22, prof=pow(max(1.-y/up,0.),.6)*(.30+.70*exp(-7.*y)); float a=abs(x)/max(prof*(.55+.8*n2),1e-3);
  float core=exp(-a*a*9.)*exp(-y*1.2), sheath=smoothstep(1.,.2,a), heat=max(core*1.15*(1.-k),sheath*(.30+.85*n2)*(1.05-.5*y))-k*.62; float f=smoothstep(.03,.25,heat)*step(y,up), foot=smoothstep(0.,.02,y);
  gl_FragColor=vec4(FR(heat)*f*uP*foot,max(f*.45,sheath*step(y,up)*(1.-k)*.4)*foot*smoothstep(1.,.8,abs(p.x)));`;

// A low running wall of flame round a circle. Its foot is the true radius of the wave.
export const CROWN = /* glsl */`float y=vUv.y, u=vUv.x; float n=N(vec2(u*9.,y*.35-uTime*.55+uSeed)), n2=N(vec2(u*27.,y*.9-uTime*1.25)); float h=.30+1.0*smoothstep(.25,.75,n);
  float body=smoothstep(1.,.15,y/h+(n2-.5)*.7), heat=body*(1.05-.55*y)*(.45+.85*n2)-max(k-.55,0.)*1.3; float f=smoothstep(.04,.26,heat)*smoothstep(0.,.03,k);
  gl_FragColor=vec4(FR(heat)*f*uP,max(f*.5,body*.35*(1.-k)));`;

// The fire that bars the Sunfall Court: a standing hedge of flame, taller where someone comes near. y is in metres above the floor.
export const WALL = /* glsl */`float a0=atan(vO.z+58.,vO.x)/6.28318, a=a0+(N(vec2(a0*9.,.31))-.5)*.030, y=vO.y, clump=smoothstep(.34,.68,N(vec2(a0*5.,.77))*.6+N(vec2(a0*17.,.13))*.4), near=smoothstep(15.,2.,length(vO.xz-uPl.xz)), eye=distance(vO,cameraPosition); float n=N(vec2(a*44.,y*.07-uTime*.13)), n2=N(vec2(a*128.,y*.17-uTime*.36)), n3=N(vec2(a*300.,y*.42-uTime*.80));
  float within=smoothstep(41.5,40.2,length(uPl.xz-vec2(0.,-58.))); float h=(.35+.45*clump+(1.9+4.8*clump)*smoothstep(.34,.70,n))*(.75+.75*near*(1.-within))*(1.-.45*within*near), t=y/h; float heat=(1.12-t)*(.10+1.75*n2)+(n3-.5)*.70*(.4+t)-.20; float f=smoothstep(.02,.26,heat)*smoothstep(.0,.55,y+(n3-.5)*.5)*step(t,1.6); float fade=(.35+.65*near)*(.10+.90*smoothstep(3.,14.,eye)); vec2 mid=vec2(0.,-58.); float duel=within*smoothstep(37.5,41.,length(cameraPosition.xz-mid)); fade*=1.-.93*duel*smoothstep(9.,3.,eye-distance(uPl,cameraPosition)); // never between the camera and a duel at the edge
  vec3 haze=uC*.05*exp(-y*.55)*smoothstep(0.,.5,y); gl_FragColor=vec4((FR(heat*(1.02-.55*t))*f*.70*uP+haze)*fade,f*.62*fade);`;

// The air torn open round a thrust blade, apex forward along +z.
export const LANCE = /* glsl */`float y=vUv.y; float n=N(vec2(vUv.x*3.,y*.35+uTime*1.6+uSeed)), n2=N(vec2(vUv.x*8.,y*.7+uTime*3.2)); float env=smoothstep(0.,.12,k)*smoothstep(1.,.7,k);
  float heat=smoothstep(.40,.78,n*.55+n2*.55)*pow(y,1.4)*1.15+pow(y,14.)*.8; float f=smoothstep(.05,.3,heat); gl_FragColor=vec4(FR(heat)*f*uP*env,f*.25*env);`;

// A marked spot: the stone cracks and glows from the middle outward, and the glow meets the rim when the blow lands. The rim is the true radius.
export const MARK = /* glsl */`float r=length(p), a=atan(p.y,p.x); vec2 q=p*3.1+uSeed*7.; float v=vor2(q+N(q*.12)*.8).x; float n=N(p*.45+uSeed), n2=N(vec2(cos(a),sin(a))*.6+uSeed+uTime*.05);
  float rim=smoothstep(1.,.985,r)*smoothstep(.935,.97,r), glow=smoothstep(.70,1.,r)*step(r,1.); float in1=smoothstep(k+.02,k-.10,r), edge=exp(-abs(r-k)*16.)*step(r,.98);
  float c=smoothstep(.075,.0,v)*in1*mix(.12,1.,smoothstep(.38,.56,N(p*.8+uSeed*3.))); float pul=.82+.18*sin(uTime*16.); vec3 col=FR(.62+.3*k)*c*(.45+.55*k)+uC*rim*(.65+.9*n2)*1.5+uC*uC*glow*glow*.22+uC*edge*(.15+.5*n);
  float on=smoothstep(0.,.08,k); gl_FragColor=vec4(col*uP*pul*on,max(smoothstep(1.,.8,r)*(.30+.35*n),max(rim*.6,c))*on);`;

// The black sun and its small children: a true black disc, a thin limb, and a halo with streamers.
export const ORB = /* glsl */`float r=length(p)/.33, d=max(r-1.,0.); vec2 a=p/max(length(p),1e-4); float sw=N(a*.30+vec2(d*.16-uTime*.05,d*.1)+uSeed), fine=N(a*.85-vec2(d*.22-uTime*.06,0.)+uSeed); float ray=smoothstep(.36,.72,sw*.65+fine*.4);
  float limb=exp(-15.*d)*(.55+.9*fine), halo=exp(-3.6*d)*(.25+1.05*ray), disc=smoothstep(1.03,.97,r); vec3 c=mix(uC,uC.b>uC.r?vec3(.70,.88,1.):vec3(1.,.84,.56),.8)*limb*2.6+mix(uC.b>uC.r?uC:vec3(1.,.40,.07),uC*uC,smoothstep(0.,.9,d))*halo*1.05;
  gl_FragColor=vec4(c*uP*(1.-disc)*smoothstep(3.,1.9,r),disc);`;
