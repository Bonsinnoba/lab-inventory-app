import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {defaultSessionPolicy,validateSessionPolicy,issueSession,readSessionPolicy} from './session-policy.js';
const policy={version:0,online_seconds:86400,privileged_offline_seconds:43200,regular_offline_seconds:172800};
test('empty singleton inherits configured lifetime without creating a policy',async()=>{const actual=await readSessionPolicy({query:async()=>({rows:[]})});assert.deepEqual(actual,defaultSessionPolicy());assert.equal(actual.version,0);});
test('policy rejects absent, fractional, negative and out of bounds lifetimes',()=>{for(const [key,max] of [['online_seconds',2592000],['privileged_offline_seconds',86400],['regular_offline_seconds',604800]])for(const value of [null,'3600',0,-1,3599,3600.5,max+1,Infinity])assert.throws(()=>validateSessionPolicy({...policy,[key]:value}));for(const value of [-1,null,'0',.5])assert.throws(()=>validateSessionPolicy({...policy,version:value}));assert.deepEqual(validateSessionPolicy(policy),policy);});
test('JWTs use the policy snapshot while offline leases obey online expiry and privilege caps',()=>{
 for(const [role,permissions,expected] of [['admin',[],43200],['member',[],86400],['member',['finance.import'],43200]]){const session=issueSession({id:'fixture',credential_version:3,role},permissions,policy),decoded=jwt.decode(session.token);assert.equal(decoded.exp-decoded.iat,86400);assert.equal(decoded.credentialVersion,3);assert.equal(session.offline_lease_seconds,expected);}
 const long={...policy,online_seconds:2592000,privileged_offline_seconds:999999,regular_offline_seconds:999999};assert.equal(issueSession({id:'x',role:'admin'},[],long).offline_lease_seconds,86400);assert.equal(issueSession({id:'x',role:'member'},[],long).offline_lease_seconds,604800);
});
test('changing policy does not mutate an already issued token',()=>{const user={id:'fixture',role:'member'},before=issueSession(user,[],policy);issueSession(user,[],{...policy,online_seconds:3600});const decoded=jwt.decode(before.token);assert.equal(decoded.exp-decoded.iat,86400);});
