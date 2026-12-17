import coordinator from './audioFocus';
import {speechText} from './speechText';
import {getReaderPreferences} from './readerPreferences';
type Focus=Pick<typeof coordinator,'subscribe'|'acquire'|'release'|'isOwner'>;
type Token={id:string;generation:number};
let sequence=0;

/** One scoped utterance. Old completion/cancel events cannot stop newer speech. */
export class FocusedSpeech {
 private token:Token|null=null;
 private utterance:SpeechSynthesisUtterance|null=null;
 private started=false;
 private disposed=false;
 private acquiring=false;
 private paused=false;
 private cancelStart:(()=>void)|null=null;
 private unsubscribe:()=>void;
 private readonly id=`speech-${++sequence}`;
 constructor(private changed:(speaking:boolean,paused:boolean)=>void,private synth:SpeechSynthesis=window.speechSynthesis,private create:(text:string)=>SpeechSynthesisUtterance=text=>new SpeechSynthesisUtterance(text),private focus:Focus=coordinator,private schedule:(work:()=>void)=>()=>void=work=>{if(typeof window==='undefined'){work();return()=>{};}const timer=window.setTimeout(work,80);return()=>window.clearTimeout(timer);}){
  this.unsubscribe=focus.subscribe(state=>{
   if(this.disposed||this.acquiring||!this.token)return;
   if(this.owns())this.start();
   else if(state.suspendedOwners.get(this.token.id)?.owner.generation!==this.token.generation)this.stop();
  });
 }
 private owns(){return !!this.token&&this.focus.isOwner(this.token.id,this.token.generation);}
 speak(text:string){
  const readable=speechText(text);if(this.disposed||!readable)return;
  this.stop();const utterance=this.create(readable),preferences=getReaderPreferences();utterance.rate=preferences.speechRate;
  const voice=this.synth.getVoices?.().find(voice=>voice.voiceURI===preferences.voiceURI);if(voice)utterance.voice=voice;
  this.utterance=utterance;
  const done=()=>{if(this.utterance===utterance)this.stop();};
  utterance.onend=done;utterance.onerror=done;
  this.acquiring=true;
  try{this.token=this.focus.acquire({type:'tts',id:this.id,replaceEqual:true,onPreempt:()=>this.stop()});}
  finally{this.acquiring=false;}
  this.start();
 }
 private start(){
  if(this.disposed||this.started||!this.utterance||!this.owns())return;
  this.started=true;this.changed(true,false);
  const utterance=this.utterance;
  this.cancelStart=this.schedule(()=>{this.cancelStart=null;if(this.disposed||this.utterance!==utterance||!this.owns())return;try{if(this.synth.paused)this.synth.resume();this.synth.speak(utterance);if(this.paused)this.synth.pause();}catch{this.stop();}});
 }
 pause(){if(this.started&&this.owns()){this.paused=true;this.synth.pause();this.changed(true,true);}}
 resume(){if(this.started&&this.owns()){this.paused=false;this.synth.resume();this.changed(true,false);}}
 stop(){
  const token=this.token,started=this.started;
  this.cancelStart?.();this.cancelStart=null;this.token=null;this.utterance=null;this.started=false;this.paused=false;
  if(started)this.synth.cancel();
  if(token)this.focus.release(token);
  if(!this.disposed)this.changed(false,false);
 }
 dispose(){if(this.disposed)return;this.disposed=true;this.unsubscribe();this.stop();}
}
