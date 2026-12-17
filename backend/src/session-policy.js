import jwt from 'jsonwebtoken';
import {config} from './config.js';

export function defaultSessionPolicy(){
 const token=jwt.decode(jwt.sign({},config.jwtSecret,{expiresIn:config.jwtExpiresIn}));
 return {version:0,online_seconds:token.exp-token.iat,privileged_offline_seconds:86400,regular_offline_seconds:604800};
}
export function validateSessionPolicy(value){
 for(const [field,max] of [['online_seconds',2592000],['privileged_offline_seconds',86400],['regular_offline_seconds',604800]]){
  if(!Number.isInteger(value?.[field])||value[field]<3600||value[field]>max)throw Object.assign(Error(`${field} must be whole seconds between 3600 and ${max}`),{status:400});
 }
 if(!Number.isInteger(value.version)||value.version<0)throw Object.assign(Error('A current policy version is required'),{status:400});
 return {version:value.version,online_seconds:value.online_seconds,privileged_offline_seconds:value.privileged_offline_seconds,regular_offline_seconds:value.regular_offline_seconds};
}
export async function readSessionPolicy(client){return (await client.query('SELECT version,online_seconds,privileged_offline_seconds,regular_offline_seconds FROM lab_session_policy WHERE singleton=true')).rows[0]||defaultSessionPolicy();}
export function issueSession(user,permissions,policy){
 const privileged=user.role==='admin'||permissions.some(p=>['audit.view','finance.view_sensitive','finance.import','users.create','users.edit','users.manage_permissions','users.manage_roles','users.reset_password'].includes(p));
 return {token:jwt.sign({userId:user.id,credentialVersion:user.credential_version},config.jwtSecret,{expiresIn:policy.online_seconds}),offline_lease_seconds:Math.min(policy.online_seconds,privileged?Math.min(86400,policy.privileged_offline_seconds):Math.min(604800,policy.regular_offline_seconds))};
}
