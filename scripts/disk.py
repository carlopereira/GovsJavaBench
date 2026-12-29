"""Read macOS block device counters directly via IOKit without spawning ioreg."""
from ctypes import CDLL, c_uint, c_int, c_void_p, c_char_p, c_longlong, byref
import time

io=CDLL('/System/Library/Frameworks/IOKit.framework/IOKit')
cf=CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')

def bind(lib,name,result,*args):
    f=getattr(lib,name)
    f.restype=result
    f.argtypes=args
    return f

match=bind(io,'IOServiceMatching',c_void_p,c_char_p)
services=bind(io,'IOServiceGetMatchingServices',c_int,c_uint,c_void_p,c_void_p)
next_service=bind(io,'IOIteratorNext',c_uint,c_uint)
release=bind(io,'IOObjectRelease',c_int,c_uint)
prop=bind(io,'IORegistryEntryCreateCFProperty',c_void_p,c_uint,c_void_p,c_void_p,c_uint)
string=bind(cf,'CFStringCreateWithCString',c_void_p,c_void_p,c_char_p,c_uint)
get=bind(cf,'CFDictionaryGetValue',c_void_p,c_void_p,c_void_p)
number=bind(cf,'CFNumberGetValue',c_int,c_void_p,c_int,c_void_p)
free=bind(cf,'CFRelease',None,c_void_p)
keys=[string(None,k,0x08000100) for k in (b'Statistics',b'Operations (Read)',b'Operations (Write)',b'Bytes (Read)',b'Bytes (Write)')]

def disks():
    iterator=c_uint()
    if services(0,match(b'IOBlockStorageDriver'),byref(iterator)):
        raise RuntimeError('IOKit service lookup failed')
    counters=[0]*4
    try:
        while True:
            device=next_service(iterator)
            if not device:
                break
            stats=prop(device,keys[0],None,0)
            release(device)
            if not stats:
                continue
            try:
                for i,key in enumerate(keys[1:]):
                    value=get(stats,key)
                    amount=c_longlong()
                    if not value or not number(value,4,byref(amount)):
                        raise RuntimeError('Missing device counter')
                    counters[i]+=amount.value
            finally:
                free(stats)
    finally:
        release(iterator)
    if not any(counters):
        raise RuntimeError('No macOS disk counters')
    return time.monotonic(),counters
