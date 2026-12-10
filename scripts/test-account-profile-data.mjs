import assert from "node:assert/strict";
import {test} from "node:test";
import {makeProfileUpdate,profileAvatarBytes,profileAvatarUri,profilePhone} from "../src/lib/accountProfileData.ts";
const local="data:image/jpeg;base64,/9j/AA==";

test("a phone is optional, private profile data, not a login identifier", () => {
  assert.equal(profilePhone(""),null);
  assert.equal(profilePhone(" (020) 1234 5678 "), "02012345678");
  assert.equal(profilePhone(" +44 7700 900123 "), "+447700900123");
  assert.equal(profilePhone("invalid"), undefined);
  assert.equal(profilePhone("+44+1"), undefined);
  assert.equal(profilePhone("123"), undefined);
  assert.throws(() => makeProfileUpdate("Ada","abc",null,false));
  assert.deepEqual(makeProfileUpdate(" Ada ","",null,false),{nickname:"Ada",phone:null});
});
test("legacy photo stays local until explicitly selected, and delete is distinct from never set", () => {
  assert.equal(profileAvatarUri(null,false,local),local);
  assert.equal(profileAvatarUri(null,true,local),null);
  assert.equal(profileAvatarUri("/9j/AA==",true,null),local);
  assert.equal(profileAvatarBytes("https://untrusted.invalid/photo"),null);
  assert.throws(() => makeProfileUpdate("Ada","", "data:image/png;base64,AA==",true));
  assert.deepEqual(makeProfileUpdate("Ada","",local,false),{nickname:"Ada",phone:null});
  assert.deepEqual(makeProfileUpdate("Ada","",local,true),{nickname:"Ada",phone:null,avatar_jpeg:"/9j/AA==",avatar_set:true});
  assert.deepEqual(makeProfileUpdate("Ada","",null,true),{nickname:"Ada",phone:null,avatar_jpeg:null,avatar_set:true});
});
